
// import express from "express";

// const router = express.Router();

// export default function doctorRoutes(database) {
//   const doctorsCollection = database.collection("doctors");

//   // Create doctor profile
//   router.post("/", async (req, res) => {
//     try {
//       const {
//         fullName,
//         email,
//         profileImage,
//         department,
//         specialization,
//         qualification,
//         experience,
//         consultationFee,
//         location,
//         clinicName,
//         licenseNumber,
//         licenseDocumentUrl,
//         bio,
//       } = req.body;

//       // Validate required fields
//       if (
//         !fullName ||
//         !department ||
//         !specialization ||
//         !qualification ||
//         !location ||
//         !licenseNumber
//       ) {
//         return res.status(400).json({
//           success: false,
//           message: "Please provide all required doctor information.",
//         });
//       }

//       if (
//         !Number.isFinite(experience) ||
//         experience < 0 ||
//         !Number.isFinite(consultationFee) ||
//         consultationFee <= 0
//       ) {
//         return res.status(400).json({
//           success: false,
//           message: "Please provide valid experience and consultation fee.",
//         });
//       }

//       // User identity must come from authentication middleware
//       if (!req.user || req.user.role !== "Operator") {
//         return res.status(401).json({
//           success: false,
//           message: "Authenticated doctor account required.",
//         });
//       }

//       const existingDoctor = await doctorsCollection.findOne({
//         userId: req.user.id,
//       });

//       if (existingDoctor) {
//         return res.status(409).json({
//           success: false,
//           message: "Doctor profile already exists.",
//         });
//       }

//       const doctorProfile = {
//         userId: req.user.id,
//         fullName: fullName.trim(),
//         email: req.user.email,
//         profileImage: profileImage || "",
//         department,
//         specialization,
//         qualification,
//         experience,
//         consultationFee,
//         location,
//         clinicName: clinicName || "",
//         licenseNumber,
//         licenseDocumentUrl: licenseDocumentUrl || "",
//         bio: bio || "",
//         verificationStatus: "pending",
//         isActive: true,
//         averageRating: 0,
//         totalReviews: 0,
//         createdAt: new Date(),
//         updatedAt: new Date(),
//       };

//       const result = await doctorsCollection.insertOne(doctorProfile);

//       res.status(201).json({
//         success: true,
//         message: "Doctor profile submitted for verification.",
//         doctorId: result.insertedId,
//       });
//     } catch (error) {
//       console.error("Create doctor profile error:", error);

//       res.status(500).json({
//         success: false,
//         message: "Failed to create doctor profile.",
//       });
//     }
//   });

//   return router;
// }
