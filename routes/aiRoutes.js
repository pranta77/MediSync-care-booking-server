
import express from "express";
import { GoogleGenAI } from "@google/genai";
import {
  authenticateUser,
  authorizeRoles,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const allowedDepartments = [
  "Cardiology",
  "Neurology",
  "Pediatrics",
  "Dermatology",
  "Orthopedics",
  "General Medicine",
];

function hasEmergencySymptoms(message) {
  const emergencyPatterns = [
    /\bchest pain\b/i,
    /\bchest pressure\b/i,
    /\bsevere shortness of breath\b/i,
    /\bdifficulty breathing\b/i,
    /\btrouble breathing\b/i,
    /\bcan't breathe\b/i,
    /\bsevere bleeding\b/i,
    /\bunconscious\b/i,
    /\bloss of consciousness\b/i,
    /\bsudden facial drooping\b/i,
    /\bone-sided weakness\b/i,
    /\bslurred speech\b/i,
    /\bseizure\b/i,
  ];

  return emergencyPatterns.some((pattern) => {
    const match = pattern.exec(message);

    if (!match) return false;

    const precedingText = message.slice(
      Math.max(0, match.index - 25),
      match.index,
    );

    const isNegated =
      /\b(no|not|without|denies|denied)\s+(?:any\s+)?(?:having\s+)?$/i.test(
        precedingText,
      );

    return !isNegated;
  });
}

router.post(
  "/chat",
  authenticateUser,
  authorizeRoles("User"),
  async (req, res) => {
    try {
      const { message } = req.body;

      if (!message || typeof message !== "string" || !message.trim()) {
        return res.status(400).json({
          success: false,
          message: "Please enter your health question.",
        });
      }

      if (message.length > 2000) {
        return res.status(400).json({
          success: false,
          message: "Your message must be under 2000 characters.",
        });
      }

      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: message.trim(),
        config: {
          systemInstruction: `
            You are MediSync's AI Health Assistant.

            Your responsibilities:
            1. Provide general health information and initial triage guidance.
            2. Recommend an appropriate department when relevant.
            3. Explain when someone should seek urgent medical care.
            4. Never provide a definitive diagnosis or prescribe medication.
            5. Never claim to replace a qualified healthcare professional.
            6. If symptoms suggest an emergency, clearly advise seeking
               immediate emergency medical care.

            Available departments:
            ${allowedDepartments.join(", ")}

            Return ONLY valid JSON with these properties:
            {
              "reply": "Helpful response to the patient",
              "department": "One available department or null",
              "urgency": "routine, urgent, or emergency"
            }

            Only recommend a department when relevant.
          `,
        },
      });

      const result = JSON.parse(response.text);
      const emergencyDetected = hasEmergencySymptoms(message);

      const department = allowedDepartments.includes(result.department)
        ? result.department
        : null;

      const doctorsCollection = req.app.locals.database.collection("doctors");

      let specialists = [];

      if (department) {
        specialists = await doctorsCollection
          .find({
            department,
            verificationStatus: "approved",
            isVerified: true,
            isActive: true,
          })
          .project({
            fullName: 1,
            department: 1,
            specialization: 1,
            qualification: 1,
            consultationFee: 1,
            location: 1,
            profileImage: 1,
          })
          .limit(5)
          .toArray();
      }

      return res.status(200).json({
  success: true,

  reply: emergencyDetected
    ? "Your symptoms may indicate a medical emergency. Please seek immediate emergency medical care or visit the nearest hospital emergency department. Do not delay seeking help while using this AI assistant."
    : result.reply,

  department: emergencyDetected
    ? null
    : department,

  urgency: emergencyDetected
    ? "emergency"
    : ["routine", "urgent", "emergency"].includes(result.urgency)
      ? result.urgency
      : "routine",

  specialists: emergencyDetected ? [] : specialists,

  disclaimer:
    "AI guidance is for informational purposes only and does not replace professional medical advice.",
});
    } catch (error) {
      console.error("AI assistant error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to process your question right now. Please try again.",
      });
    }
  },
);

export default router;
