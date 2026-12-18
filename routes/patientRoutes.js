
import express from "express";
import { ObjectId } from "mongodb";
import { authenticateUser } from "../middleware/authMiddleware.js";

const router = express.Router();

export default function patientRoutes(database, mongoClient) {
  const appointmentsCollection = database.collection("appointments");
  const slotsCollection = database.collection("slots");

  // Book a consultation slot
  router.post("/appointments", authenticateUser, async (req, res) => {
    let session;

    try {
      if (req.user.role !== "User") {
        return res.status(403).json({
          success: false,
          message: "Patient access only.",
        });
      }

      const { slotId } = req.body;

      if (!slotId || !ObjectId.isValid(slotId)) {
        return res.status(400).json({
          success: false,
          message: "A valid slot ID is required.",
        });
      }

      session = mongoClient.startSession();

      let appointmentId;

      await session.withTransaction(async () => {
        // Reserve the slot only if it is still available
        const slotUpdate = await slotsCollection.updateOne(
          {
            _id: new ObjectId(slotId),
            status: "Available",
          },
          {
            $set: {
              status: "Booked",
              updatedAt: new Date(),
            },
          },
          { session }
        );

        if (slotUpdate.modifiedCount !== 1) {
          const error = new Error(
            "This consultation slot is no longer available."
          );
          error.statusCode = 409;
          throw error;
        }

        // Get the reserved slot details
        const slot = await slotsCollection.findOne(
          { _id: new ObjectId(slotId) },
          { session }
        );

        const appointment = {
          slotId: slot._id,
          patientId: req.user.id,
          patientEmail: req.user.email,
          doctorId: slot.doctorId,
          doctorName: slot.doctorName,
          department: slot.department,
          date: slot.date,
          startTime: slot.startTime,
          endTime: slot.endTime,
          consultationFee: slot.consultationFee,
          mode: slot.mode,
          status: "Pending",
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        const result = await appointmentsCollection.insertOne(
          appointment,
          { session }
        );

        appointmentId = result.insertedId;
      });

      return res.status(201).json({
        success: true,
        message: "Appointment booked successfully.",
        appointmentId,
      });
    } catch (error) {
      console.error("Book appointment error:", error);

      if (error.statusCode === 409) {
        return res.status(409).json({
          success: false,
          message: error.message,
        });
      }

      return res.status(500).json({
        success: false,
        message: "Failed to book appointment.",
      });
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  });

  // Get logged-in patient's appointments
  router.get("/appointments", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "User") {
        return res.status(403).json({
          success: false,
          message: "Patient access only.",
        });
      }

      const appointments = await appointmentsCollection
        .find({ patientId: req.user.id })
        .sort({ createdAt: -1 })
        .toArray();

      return res.status(200).json({
        success: true,
        totalAppointments: appointments.length,
        appointments,
      });
    } catch (error) {
      console.error("Patient appointments error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to retrieve appointments.",
      });
    }
  });

  // Get logged-in patient's appointment summary
  router.get("/summary", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "User") {
        return res.status(403).json({
          success: false,
          message: "Patient access only.",
        });
      }

      const today = new Date().toISOString().slice(0, 10);

      const summary = await appointmentsCollection
        .aggregate([
          {
            $match: {
              patientId: req.user.id,
            },
          },
          {
            $group: {
              _id: null,
              totalAppointments: { $sum: 1 },
              upcoming: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $in: ["$status", ["Pending", "Confirmed"]] },
                        { $gte: ["$date", today] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              completed: {
                $sum: {
                  $cond: [
                    { $eq: ["$status", "Completed"] },
                    1,
                    0,
                  ],
                },
              },
              cancelled: {
                $sum: {
                  $cond: [
                    { $eq: ["$status", "Cancelled"] },
                    1,
                    0,
                  ],
                },
              },
            },
          },
          {
            $project: {
              _id: 0,
              totalAppointments: 1,
              upcoming: 1,
              completed: 1,
              cancelled: 1,
            },
          },
        ])
        .toArray();

      return res.status(200).json({
        success: true,
        summary: summary[0] || {
          totalAppointments: 0,
          upcoming: 0,
          completed: 0,
          cancelled: 0,
        },
      });
    } catch (error) {
      console.error("Patient summary error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to retrieve appointment summary.",
      });
    }
  });

  return router;
}
