
import express from "express";
import { ObjectId } from "mongodb";
import { authenticateUser } from "../middleware/authMiddleware.js";

const router = express.Router();

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default function doctorRoutes(database) {
  const doctorsCollection = database.collection("doctors");

  
// Get doctors with search, filters, sorting and pagination
router.get("/", async (req, res) => {
  try {
    const {
      search,
      department,
      location,
      minFee,
      maxFee,
      verified,
      sort = "recommended",
      page = "1",
      limit = "6",
    } = req.query;

    const currentPage = Math.max(1, Number(page));
    const pageLimit = Math.min(50, Math.max(1, Number(limit)));

    if (
      !Number.isInteger(currentPage) ||
      !Number.isInteger(pageLimit) ||
      (minFee !== undefined &&
        (!Number.isFinite(Number(minFee)) || Number(minFee) < 0)) ||
      (maxFee !== undefined &&
        (!Number.isFinite(Number(maxFee)) || Number(maxFee) < 0)) ||
      (minFee !== undefined &&
        maxFee !== undefined &&
        Number(minFee) > Number(maxFee)) ||
      (verified !== undefined && !["true", "false"].includes(verified))
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid filter or pagination values.",
      });
    }

    const filter = {
      verificationStatus: "approved",
      isActive: true,
    };

    // Verified doctor filter
    if (verified === "true") {
      filter.isVerified = true;
    }

    // Search by name, specialization, qualification or clinic
    if (search?.trim()) {
      const searchRegex = new RegExp(escapeRegex(search.trim()), "i");

      filter.$or = [
        { fullName: searchRegex },
        { specialization: searchRegex },
        { qualification: searchRegex },
        { clinicName: searchRegex },
      ];
    }

    // Department filter
    if (department && department !== "All Departments") {
      filter.department = department;
    }

    // Location filter
    if (location?.trim()) {
      filter.location = {
        $regex: escapeRegex(location.trim()),
        $options: "i",
      };
    }

    // Consultation fee filter
    if (minFee !== undefined || maxFee !== undefined) {
      filter.consultationFee = {};

      if (minFee !== undefined) {
        filter.consultationFee.$gte = Number(minFee);
      }

      if (maxFee !== undefined) {
        filter.consultationFee.$lte = Number(maxFee);
      }
    }

    // Sorting options
    const sortOptions = {
      recommended: { averageRating: -1 },
      rating: { averageRating: -1 },
      "fee-low": { consultationFee: 1 },
      "fee-high": { consultationFee: -1 },
    };

    if (!sortOptions[sort]) {
      return res.status(400).json({
        success: false,
        message: "Invalid sorting option.",
      });
    }

    const totalDoctors = await doctorsCollection.countDocuments(filter);

    const doctors = await doctorsCollection
      .find(filter)
      .sort(sortOptions[sort])
      .skip((currentPage - 1) * pageLimit)
      .limit(pageLimit)
      .project({
        fullName: 1,
        profileImage: 1,
        department: 1,
        specialization: 1,
        qualification: 1,
        experience: 1,
        consultationFee: 1,
        location: 1,
        clinicName: 1,
        averageRating: 1,
        totalReviews: 1,
        isVerified: 1,
      })
      .toArray();

    res.status(200).json({
      success: true,
      totalDoctors,
      currentPage,
      totalPages: Math.ceil(totalDoctors / pageLimit),
      doctors,
    });
  } catch (error) {
    console.error("Get doctors error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve doctors.",
    });
  }
});


// Get single doctor details
router.get("/:doctorId", async (req, res) => {
  try {
    const { doctorId } = req.params;

    // Validate doctor ID
    if (!ObjectId.isValid(doctorId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid doctor ID.",
      });
    }

    // Find approved and active doctor
    const doctor = await doctorsCollection.findOne(
      {
        _id: new ObjectId(doctorId),
        verificationStatus: "approved",
        isActive: true,
      },
      {
        projection: {
          fullName: 1,
          profileImage: 1,
          department: 1,
          specialization: 1,
          qualification: 1,
          experience: 1,
          consultationFee: 1,
          location: 1,
          clinicName: 1,
          averageRating: 1,
          totalReviews: 1,
          bio: 1,
        },
      }
    );

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found.",
      });
    }

    res.status(200).json({
      success: true,
      doctor,
    });
  } catch (error) {
    console.error("Get doctor details error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve doctor details.",
    });
  }
});


// Get all doctors for Admin management
router.get("/admin/all", authenticateUser, async (req, res) => {
  try {
    if (req.user.role !== "Admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied. Admin only.",
      });
    }

    const doctors = await doctorsCollection
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      totalDoctors: doctors.length,
      doctors,
    });
  } catch (error) {
    console.error("Get all doctors error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve doctors.",
    });
  }
});

// Toggle doctor verification badge (Admin only)
router.patch(
  "/admin/:doctorId/verification",
  authenticateUser,
  async (req, res) => {
    try {
      if (req.user.role !== "Admin") {
        return res.status(403).json({
          success: false,
          message: "Access denied. Admin only.",
        });
      }

      const { doctorId } = req.params;
      const { isVerified } = req.body;

      if (!ObjectId.isValid(doctorId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid doctor ID.",
        });
      }

      if (typeof isVerified !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "isVerified must be true or false.",
        });
      }

      const result = await doctorsCollection.updateOne(
        {
          _id: new ObjectId(doctorId),
          verificationStatus: "approved",
        },
        {
          $set: {
            isVerified,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Approved doctor not found.",
        });
      }

      return res.status(200).json({
        success: true,
        message: `Doctor verification badge ${isVerified ? "enabled" : "disabled"} successfully.`,
      });
    } catch (error) {
      console.error("Toggle doctor verification error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to update doctor verification badge.",
      });
    }
  }
);

// Suspend or reactivate doctor account (Admin only)
router.patch(
  "/admin/:doctorId/status",
  authenticateUser,
  async (req, res) => {
    try {
      if (req.user.role !== "Admin") {
        return res.status(403).json({
          success: false,
          message: "Access denied. Admin only.",
        });
      }

      const { doctorId } = req.params;
      const { isActive } = req.body;

      if (!ObjectId.isValid(doctorId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid doctor ID.",
        });
      }

      if (typeof isActive !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "isActive must be true or false.",
        });
      }

      const doctor = await doctorsCollection.findOne({
        _id: new ObjectId(doctorId),
      });

      if (!doctor) {
        return res.status(404).json({
          success: false,
          message: "Doctor not found.",
        });
      }

      await doctorsCollection.updateOne(
        { _id: new ObjectId(doctorId) },
        { $set: { isActive, updatedAt: new Date() } }
      );

      await database.collection("user").updateOne(
        { _id: new ObjectId(doctor.userId) },
        { $set: { isActive, updatedAt: new Date() } }
      );

      return res.status(200).json({
        success: true,
        message: `Doctor account ${isActive ? "reactivated" : "suspended"} successfully.`,
      });
    } catch (error) {
      console.error("Doctor account status error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to update doctor account status.",
      });
    }
  }
);

// Get all doctor applications (Admin only)
router.get("/admin/applications", authenticateUser, async (req, res) => {
  try {
    if (req.user.role !== "Admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied. Admin only.",
      });
    }

    const applications = await doctorsCollection
      .find({ verificationStatus: "pending" })
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      totalApplications: applications.length,
      applications,
    });
  } catch (error) {
    console.error("Get doctor applications error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve doctor applications.",
    });
  }
});

// Approve or reject doctor application (Admin only)
router.patch(
  "/admin/applications/:doctorId",
  authenticateUser,
  async (req, res) => {
    try {
      if (req.user.role !== "Admin") {
        return res.status(403).json({
          success: false,
          message: "Access denied. Admin only.",
        });
      }

      const { doctorId } = req.params;
      const { status, rejectionReason } = req.body;

      if (!ObjectId.isValid(doctorId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid doctor ID.",
        });
      }

      if (!["approved", "rejected"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Status must be approved or rejected.",
        });
      }

      if (
        status === "rejected" &&
        (!rejectionReason || !rejectionReason.trim())
      ) {
        return res.status(400).json({
          success: false,
          message: "Please provide a rejection reason.",
        });
      }

      const updateFields = {
        verificationStatus: status,
        updatedAt: new Date(),
        reviewedAt: new Date(),
        reviewedBy: req.user.id,
      };

      if (status === "rejected") {
        updateFields.rejectionReason = rejectionReason.trim();
      } else {
        updateFields.rejectionReason = "";
      }

      const result = await doctorsCollection.updateOne(
        {
          _id: new ObjectId(doctorId),
          verificationStatus: "pending",
        },
        { $set: updateFields }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Pending doctor application not found.",
        });
      }

      return res.status(200).json({
        success: true,
        message: `Doctor application ${status} successfully.`,
      });
    } catch (error) {
      console.error("Doctor application review error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to review doctor application.",
      });
    }
  }
);

  // Create doctor profile
  router.post("/", authenticateUser, async (req, res) => {
    try {
      const {
        fullName,
        profileImage,
        department,
        specialization,
        qualification,
        experience,
        consultationFee,
        location,
        clinicName,
        licenseNumber,
        licenseDocumentUrl,
        bio,
      } = req.body;

      if (
        !fullName ||
        !department ||
        !specialization ||
        !qualification ||
        !location ||
        !licenseNumber
      ) {
        return res.status(400).json({
          success: false,
          message: "Please provide all required doctor information.",
        });
      }

      if (
        !Number.isFinite(experience) ||
        experience < 0 ||
        !Number.isFinite(consultationFee) ||
        consultationFee <= 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Please provide valid experience and consultation fee.",
        });
      }

      if (req.user.role !== "Operator") {
        return res.status(403).json({
          success: false,
          message: "Authenticated doctor account required.",
        });
      }

      const existingDoctor = await doctorsCollection.findOne({
        userId: req.user.id,
      });

      if (existingDoctor) {
        return res.status(409).json({
          success: false,
          message: "Doctor profile already exists.",
        });
      }

      const doctorProfile = {
        userId: req.user.id,
        fullName: fullName.trim(),
        email: req.user.email,
        profileImage: profileImage || "",
        department,
        specialization,
        qualification,
        experience,
        consultationFee,
        location,
        clinicName: clinicName || "",
        licenseNumber,
        licenseDocumentUrl: licenseDocumentUrl || "",
        bio: bio || "",
        verificationStatus: "pending",
        isActive: true,
        averageRating: 0,
        totalReviews: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const result = await doctorsCollection.insertOne(doctorProfile);

      res.status(201).json({
        success: true,
        message: "Doctor profile submitted for verification.",
        doctorId: result.insertedId,
      });
    } catch (error) {
      console.error("Create doctor profile error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to create doctor profile.",
      });
    }
  });

  return router;
}
