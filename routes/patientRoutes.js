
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

  return router;
}
