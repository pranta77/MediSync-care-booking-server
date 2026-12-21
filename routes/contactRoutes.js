
import express from "express";

const router = express.Router();

export default function contactRoutes(database) {
  const supportTicketsCollection = database.collection("supportTickets");

  // Submit a support ticket
  router.post("/support-ticket", async (req, res) => {
    try {
      const { name, email, subject, message } = req.body;

      // Validate required fields
      if (!name?.trim() || !email?.trim() || !subject?.trim() || !message?.trim()) {
        return res.status(400).json({
          success: false,
          message: "All fields are required.",
        });
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailRegex.test(email.trim())) {
        return res.status(400).json({
          success: false,
          message: "Please provide a valid email address.",
        });
      }

      const supportTicket = {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        subject: subject.trim(),
        message: message.trim(),
        status: "open",
        createdAt: new Date(),
      };

      const result = await supportTicketsCollection.insertOne(supportTicket);

      return res.status(201).json({
        success: true,
        message: "Your support ticket has been submitted successfully.",
        ticketId: result.insertedId,
      });
    } catch (error) {
      console.error("Support ticket submission error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to submit your support ticket.",
      });
    }
  });

  return router;
}
