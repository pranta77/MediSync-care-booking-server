import express from "express";
import { ObjectId } from "mongodb";
import { authenticateUser } from "../middleware/authMiddleware.js";

const router = express.Router();

export default function operatorRoutes(database) {
  const appointmentsCollection = database.collection("appointments");
  const usersCollection = database.collection("user");
  const prescriptionsCollection = database.collection("prescriptions");
  const medicalRecordsCollection = database.collection("medicalRecords");

  // Get operator's patient queue
  router.get("/appointments", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "Operator") {
        return res.status(403).json({
          success: false,
          message: "Access denied. Operators only.",
        });
      }

      const appointments = await appointmentsCollection
        .find({ doctorId: req.user.id })
        .sort({ date: 1, startTime: 1 })
        .toArray();

      const patientIds = appointments.map(
        (appointment) => new ObjectId(appointment.patientId)
      );

      const patients = await usersCollection
        .find(
          { _id: { $in: patientIds } },
          { projection: { name: 1, email: 1, image: 1 } }
        )
        .toArray();

      const patientMap = new Map(
        patients.map((patient) => [patient._id.toString(), patient])
      );

      const queue = appointments.map((appointment) => ({
        ...appointment,
        patient: patientMap.get(appointment.patientId) || null,
      }));

      return res.status(200).json({
        success: true,
        totalAppointments: queue.length,
        appointments: queue,
      });
    } catch (error) {
      console.error("Operator appointments error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch patient queue.",
      });
    }
  });

    // Mark patient attendance
  router.patch(
    "/appointments/:appointmentId/attendance",
    authenticateUser,
    async (req, res) => {
      try {
        if (req.user.role !== "Operator") {
          return res.status(403).json({
            success: false,
            message: "Access denied. Operators only.",
          });
        }

        const { appointmentId } = req.params;
        const { attendanceStatus } = req.body;

        if (!ObjectId.isValid(appointmentId)) {
          return res.status(400).json({
            success: false,
            message: "Invalid appointment ID.",
          });
        }

        if (!["Present", "Absent"].includes(attendanceStatus)) {
          return res.status(400).json({
            success: false,
            message: "Attendance must be Present or Absent.",
          });
        }

        const result = await appointmentsCollection.updateOne(
          {
            _id: new ObjectId(appointmentId),
            doctorId: req.user.id,
            status: { $in: ["Pending", "In-Progress", "Completed"] },
          },
          {
            $set: {
              attendanceStatus,
              updatedAt: new Date(),
            },
          }
        );

        if (!result.matchedCount) {
          return res.status(404).json({
            success: false,
            message: "Appointment not found or unavailable.",
          });
        }

        return res.status(200).json({
          success: true,
          message: "Attendance updated successfully.",
          attendanceStatus,
        });
      } catch (error) {
        console.error("Attendance update error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to update attendance.",
        });
      }
    }
  );

    // Update consultation progress
  router.patch(
    "/appointments/:appointmentId/status",
    authenticateUser,
    async (req, res) => {
      try {
        if (req.user.role !== "Operator") {
          return res.status(403).json({
            success: false,
            message: "Access denied. Operators only.",
          });
        }

        const { appointmentId } = req.params;
        const { status } = req.body;

        if (!ObjectId.isValid(appointmentId)) {
          return res.status(400).json({
            success: false,
            message: "Invalid appointment ID.",
          });
        }

        if (!["In-Progress", "Completed"].includes(status)) {
          return res.status(400).json({
            success: false,
            message: "Status must be In-Progress or Completed.",
          });
        }

        const appointment = await appointmentsCollection.findOne({
          _id: new ObjectId(appointmentId),
          doctorId: req.user.id,
        });

        if (!appointment) {
          return res.status(404).json({
            success: false,
            message: "Appointment not found.",
          });
        }

        const allowedTransitions = {
          Pending: ["In-Progress"],
          "In-Progress": ["Completed"],
        };

        if (!allowedTransitions[appointment.status]?.includes(status)) {
          return res.status(400).json({
            success: false,
            message: `Cannot change appointment status from ${appointment.status} to ${status}.`,
          });
        }

        await appointmentsCollection.updateOne(
          {
            _id: new ObjectId(appointmentId),
            doctorId: req.user.id,
            status: appointment.status,
          },
          {
            $set: {
              status,
              updatedAt: new Date(),
            },
          }
        );

        return res.status(200).json({
          success: true,
          message: "Consultation progress updated successfully.",
          status,
        });
      } catch (error) {
        console.error("Consultation progress error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to update consultation progress.",
        });
      }
    }
  );

   
  // Create digital prescription
  router.post(
    "/appointments/:appointmentId/prescription",
    authenticateUser,
    async (req, res) => {
      try {
        if (req.user.role !== "Operator") {
          return res.status(403).json({
            success: false,
            message: "Access denied. Operators only.",
          });
        }

        const { appointmentId } = req.params;
        const { diagnosis, medicines, instructions } = req.body;

        if (!ObjectId.isValid(appointmentId)) {
          return res.status(400).json({
            success: false,
            message: "Invalid appointment ID.",
          });
        }

        if (
          !diagnosis?.trim() ||
          !Array.isArray(medicines) ||
          medicines.length === 0
        ) {
          return res.status(400).json({
            success: false,
            message: "Diagnosis and at least one medicine are required.",
          });
        }

        const appointment = await appointmentsCollection.findOne({
          _id: new ObjectId(appointmentId),
          doctorId: req.user.id,
          status: "Completed",
        });

        if (!appointment) {
          return res.status(404).json({
            success: false,
            message: "Completed appointment not found.",
          });
        }

        // Get actual patient information
        const patient = await usersCollection.findOne({
          _id: new ObjectId(appointment.patientId),
        });

        const validMedicines = medicines.every(
          (medicine) =>
            medicine.name?.trim() &&
            medicine.dosage?.trim() &&
            medicine.frequency?.trim() &&
            medicine.duration?.trim()
        );

        if (!validMedicines) {
          return res.status(400).json({
            success: false,
            message:
              "Each medicine requires name, dosage, frequency, and duration.",
          });
        }

        const existingPrescription = await prescriptionsCollection.findOne({
          appointmentId: new ObjectId(appointmentId),
        });

        if (existingPrescription) {
          return res.status(409).json({
            success: false,
            message: "A prescription already exists for this appointment.",
          });
        }

        const prescription = {
          appointmentId: new ObjectId(appointmentId),
          patientId: appointment.patientId,
          doctorId: req.user.id,
          doctorName: appointment.doctorName,
          patientName: patient?.name || "Patient",
          diagnosis: diagnosis.trim(),
          medicines: medicines.map((medicine) => ({
            name: medicine.name.trim(),
            dosage: medicine.dosage.trim(),
            frequency: medicine.frequency.trim(),
            duration: medicine.duration.trim(),
          })),
          instructions: instructions?.trim() || "",
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        const result = await prescriptionsCollection.insertOne(prescription);

        return res.status(201).json({
          success: true,
          message: "Prescription created successfully.",
          prescriptionId: result.insertedId,
        });
      } catch (error) {
        console.error("Prescription creation error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to create prescription.",
        });
      }
    }
  );


  // Save consultation notes
  router.patch(
    "/appointments/:appointmentId/notes",
    authenticateUser,
    async (req, res) => {
      try {
        if (req.user.role !== "Operator") {
          return res.status(403).json({
            success: false,
            message: "Access denied. Operators only.",
          });
        }

        const { appointmentId } = req.params;
        const { consultationNotes } = req.body;

        if (!ObjectId.isValid(appointmentId)) {
          return res.status(400).json({
            success: false,
            message: "Invalid appointment ID.",
          });
        }

        if (
          typeof consultationNotes !== "string" ||
          !consultationNotes.trim()
        ) {
          return res.status(400).json({
            success: false,
            message: "Consultation notes are required.",
          });
        }

        const result = await appointmentsCollection.updateOne(
          {
            _id: new ObjectId(appointmentId),
            doctorId: req.user.id,
            status: "Completed",
          },
          {
            $set: {
              consultationNotes: consultationNotes.trim(),
              notesUpdatedAt: new Date(),
            },
          }
        );

        if (!result.matchedCount) {
          return res.status(404).json({
            success: false,
            message: "Completed appointment not found.",
          });
        }

        return res.status(200).json({
          success: true,
          message: "Consultation notes saved successfully.",
        });
      } catch (error) {
        console.error("Consultation notes error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to save consultation notes.",
        });
      }
    }
  );

    // Get patient's medical history and symptom logs
  router.get(
    "/appointments/:appointmentId/medical-records",
    authenticateUser,
    async (req, res) => {
      try {
        if (req.user.role !== "Operator") {
          return res.status(403).json({
            success: false,
            message: "Access denied. Operators only.",
          });
        }

        const { appointmentId } = req.params;

        if (!ObjectId.isValid(appointmentId)) {
          return res.status(400).json({
            success: false,
            message: "Invalid appointment ID.",
          });
        }

        const appointment = await appointmentsCollection.findOne({
          _id: new ObjectId(appointmentId),
          doctorId: req.user.id,
        });

        if (!appointment) {
          return res.status(404).json({
            success: false,
            message: "Appointment not found.",
          });
        }

        const medicalRecords = await medicalRecordsCollection
          .find({ patientId: appointment.patientId })
          .sort({ createdAt: -1 })
          .toArray();

        return res.status(200).json({
          success: true,
          medicalRecords,
        });
      } catch (error) {
        console.error("Patient medical history error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to retrieve patient medical records.",
        });
      }
    }
  );

  return router;
}