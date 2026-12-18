
import express from "express";
import { authenticateUser } from "../middleware/authMiddleware.js";

const router = express.Router();

export default function patientRoutes(database) {
  const appointmentsCollection = database.collection("appointments");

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

      res.status(200).json({
        success: true,
        totalAppointments: appointments.length,
        appointments,
      });
    } catch (error) {
      console.error("Patient appointments error:", error);

      res.status(500).json({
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
                  $cond: [{ $eq: ["$status", "Completed"] }, 1, 0],
                },
              },

              cancelled: {
                $sum: {
                  $cond: [{ $eq: ["$status", "Cancelled"] }, 1, 0],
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

      res.status(200).json({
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

      res.status(500).json({
        success: false,
        message: "Failed to retrieve appointment summary.",
      });
    }
  });


  return router;
}
