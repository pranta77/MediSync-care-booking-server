import express from "express";
import { ObjectId } from "mongodb";

import { authenticateUser } from "../middleware/authMiddleware.js";

const router = express.Router();

export default function slotRoutes(database, mongoClient) {
  const doctorsCollection = database.collection("doctors");
  const slotsCollection = database.collection("slots");
  const slotLocksCollection = database.collection("slotLocks");

  // Get logged-in operator's own schedule
  router.get("/my-slots", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "Operator") {
        return res.status(403).json({
          success: false,
          message: "Operator access only.",
        });
      }

      const slots = await slotsCollection
        .find({ doctorId: req.user.id })
        .sort({ date: 1, startTime: 1 })
        .toArray();

      return res.status(200).json({
        success: true,
        totalSlots: slots.length,
        slots,
      });
    } catch (error) {
      console.error("Get operator slots error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to retrieve your schedule.",
      });
    }
  });

  // Get available slots for a doctor
  router.get("/:doctorId", async (req, res) => {
    try {
      const { doctorId } = req.params;

      // Validate MongoDB doctor ID
      if (!ObjectId.isValid(doctorId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid doctor ID.",
        });
      }

      // Find doctor using MongoDB profile ID
      const doctor = await doctorsCollection.findOne({
        _id: new ObjectId(doctorId),
        verificationStatus: "approved",
        isActive: true,
      });

      if (!doctor) {
        return res.status(404).json({
          success: false,
          message: "Verified doctor not found.",
        });
      }

      const today = new Date().toISOString().slice(0, 10);

      // Find slots using the doctor's account ID
      const slots = await slotsCollection
        .find({
          doctorId: doctor.userId,
          date: { $gte: today },
          status: "Available",
        })
        .sort({ date: 1, startTime: 1 })
        .toArray();

      return res.status(200).json({
        success: true,
        totalSlots: slots.length,
        slots,
      });
    } catch (error) {
      console.error("Get available slots error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to retrieve available slots.",
      });
    }
  });

  // Create a consultation slot
  router.post("/", authenticateUser, async (req, res) => {
    let session;

    try {
      if (req.user.role !== "Operator") {
        return res.status(403).json({
          success: false,
          message: "Only doctors can create consultation slots.",
        });
      }

      const { date, startTime, endTime, consultationFee, mode } = req.body;

      if (!date || !startTime || !endTime || !mode) {
        return res.status(400).json({
          success: false,
          message: "Date, start time, end time and mode are required.",
        });
      }
      const fee = Number(consultationFee);

      if (
        consultationFee === undefined ||
        consultationFee === null ||
        consultationFee === "" ||
        !Number.isFinite(fee) ||
        fee <= 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Consultation fee must be a valid positive number.",
        });
      }

      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

      if (
        !datePattern.test(date) ||
        !timePattern.test(startTime) ||
        !timePattern.test(endTime)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid date or time format.",
        });
      }

      const selectedDate = new Date(`${date}T00:00:00.000Z`);
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);

      if (
        Number.isNaN(selectedDate.getTime()) ||
        selectedDate.toISOString().slice(0, 10) !== date ||
        selectedDate < today
      ) {
        return res.status(400).json({
          success: false,
          message: "Please select a valid future date.",
        });
      }

      if (startTime >= endTime) {
        return res.status(400).json({
          success: false,
          message: "End time must be later than start time.",
        });
      }

      if (!["Online", "In-Person"].includes(mode)) {
        return res.status(400).json({
          success: false,
          message: "Invalid consultation mode.",
        });
      }

      const doctor = await doctorsCollection.findOne({
        userId: req.user.id,
        verificationStatus: "approved",
        isActive: true,
      });

      if (!doctor) {
        return res.status(403).json({
          success: false,
          message: "Your doctor profile must be approved and active.",
        });
      }

      const newSlot = {
        doctorId: req.user.id,
        doctorName: doctor.fullName,
        department: doctor.department,
        date,
        startTime,
        endTime,
        consultationFee: fee,
        mode,
        status: "Available",
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Protect slot creation against simultaneous requests
      session = mongoClient.startSession();

      let slotId;

      await session.withTransaction(async () => {
        // All slot creation requests update the same lock document
        await slotLocksCollection.updateOne(
          { _id: "slot-creation-lock" },
          { $inc: { sequence: 1 } },
          { session },
        );

        // Check for overlapping slots
        const existingSlot = await slotsCollection.findOne(
          {
            doctorId: req.user.id,
            date,
            status: { $ne: "Cancelled" },
            startTime: { $lt: endTime },
            endTime: { $gt: startTime },
          },
          { session },
        );

        if (existingSlot) {
          const error = new Error(
            "This time overlaps with an existing consultation slot.",
          );
          error.statusCode = 409;
          throw error;
        }

        const result = await slotsCollection.insertOne(newSlot, {
          session,
        });

        slotId = result.insertedId;
      });

      return res.status(201).json({
        success: true,
        message: "Consultation slot created successfully.",
        slotId,
      });
    } catch (error) {
      console.error("Create consultation slot error:", error);

      if (error.statusCode === 409) {
        return res.status(409).json({
          success: false,
          message: error.message,
        });
      }

      return res.status(500).json({
        success: false,
        message: "Failed to create consultation slot.",
      });
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  });

  // Update an available consultation slot
  router.patch("/:slotId", authenticateUser, async (req, res) => {
    let session;

    try {
      if (req.user.role !== "Operator") {
        return res.status(403).json({
          success: false,
          message: "Operator access only.",
        });
      }

      const { slotId } = req.params;
      const { date, startTime, endTime, consultationFee, mode } = req.body;

      if (!ObjectId.isValid(slotId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid slot ID.",
        });
      }

      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

      if (
        !date ||
        !startTime ||
        !endTime ||
        !mode ||
        !datePattern.test(date) ||
        !timePattern.test(startTime) ||
        !timePattern.test(endTime)
      ) {
        return res.status(400).json({
          success: false,
          message: "Valid date, start time, end time and mode are required.",
        });
      }

      const fee = Number(consultationFee);

if (
  consultationFee === undefined ||
  consultationFee === null ||
  consultationFee === "" ||
  !Number.isFinite(fee) ||
  fee <= 0
) {
  return res.status(400).json({
    success: false,
    message: "Consultation fee must be a valid positive number.",
  });
}

      const selectedDate = new Date(`${date}T00:00:00.000Z`);
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);

      if (
        Number.isNaN(selectedDate.getTime()) ||
        selectedDate.toISOString().slice(0, 10) !== date ||
        selectedDate < today
      ) {
        return res.status(400).json({
          success: false,
          message: "Please select a valid future date.",
        });
      }

      if (startTime >= endTime) {
        return res.status(400).json({
          success: false,
          message: "End time must be later than start time.",
        });
      }

      if (!["Online", "In-Person"].includes(mode)) {
        return res.status(400).json({
          success: false,
          message: "Invalid consultation mode.",
        });
      }

      const doctor = await doctorsCollection.findOne({
        userId: req.user.id,
        verificationStatus: "approved",
        isActive: true,
      });

      if (!doctor) {
        return res.status(403).json({
          success: false,
          message: "Your doctor profile must be approved and active.",
        });
      }

      session = mongoClient.startSession();

      await session.withTransaction(async () => {
        // Use the existing lock to protect against overlapping updates
        await slotLocksCollection.updateOne(
          { _id: "slot-creation-lock" },
          { $inc: { sequence: 1 } },
          { session },
        );

        const currentSlot = await slotsCollection.findOne(
          {
            _id: new ObjectId(slotId),
            doctorId: req.user.id,
            status: "Available",
          },
          { session },
        );

        if (!currentSlot) {
          const error = new Error(
            "Available slot not found or you cannot update this slot.",
          );
          error.statusCode = 404;
          throw error;
        }

        // Check for overlapping slots, excluding the current slot
        const existingSlot = await slotsCollection.findOne(
          {
            _id: { $ne: new ObjectId(slotId) },
            doctorId: req.user.id,
            date,
            status: { $ne: "Cancelled" },
            startTime: { $lt: endTime },
            endTime: { $gt: startTime },
          },
          { session },
        );

        if (existingSlot) {
          const error = new Error(
            "This time overlaps with an existing consultation slot.",
          );
          error.statusCode = 409;
          throw error;
        }

        await slotsCollection.updateOne(
          {
            _id: new ObjectId(slotId),
            doctorId: req.user.id,
            status: "Available",
          },
          {
            $set: {
              date,
              startTime,
              endTime,
              mode,
             consultationFee: fee,
              updatedAt: new Date(),
            },
          },
          { session },
        );
      });

      return res.status(200).json({
        success: true,
        message: "Consultation slot updated successfully.",
      });
    } catch (error) {
      console.error("Update consultation slot error:", error);

      if ([404, 409].includes(error.statusCode)) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.message,
        });
      }

      return res.status(500).json({
        success: false,
        message: "Failed to update consultation slot.",
      });
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  });

  // Delete an available consultation slot
  router.delete("/:slotId", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "Operator") {
        return res.status(403).json({
          success: false,
          message: "Operator access only.",
        });
      }

      const { slotId } = req.params;

      if (!ObjectId.isValid(slotId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid slot ID.",
        });
      }

      const slot = await slotsCollection.findOne({
        _id: new ObjectId(slotId),
        doctorId: req.user.id,
      });

      if (!slot) {
        return res.status(404).json({
          success: false,
          message: "Slot not found.",
        });
      }

      if (slot.status !== "Available") {
        return res.status(409).json({
          success: false,
          message: "Booked slots cannot be deleted.",
        });
      }

      const result = await slotsCollection.deleteOne({
        _id: new ObjectId(slotId),
        doctorId: req.user.id,
        status: "Available",
      });

      if (result.deletedCount === 0) {
        return res.status(409).json({
          success: false,
          message: "Slot is no longer available for deletion.",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Consultation slot deleted successfully.",
      });
    } catch (error) {
      console.error("Delete consultation slot error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to delete consultation slot.",
      });
    }
  });

  return router;
}
