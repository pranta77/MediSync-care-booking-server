import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient } from "mongodb";
import { toNodeHandler } from "better-auth/node";
import Stripe from "stripe";

import { createAuth } from "./auth.js";
import doctorRoutes from "./routes/doctorRoutes.js";
import patientRoutes from "./routes/patientRoutes.js";
import slotRoutes from "./routes/slotRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import operatorRoutes from "./routes/operatorRoutes.js";
import contactRoutes from "./routes/contactRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";


const app = express();
const PORT = process.env.PORT || 5000;

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// CORS middleware
app.use(cors({
  origin: [
    "http://localhost:3000",
    "https://medisync-care-booking-client.vercel.app",
  ],
  credentials: true,
}));

// MongoDB connection
const client = new MongoClient(process.env.MONGODB_URI);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("Successfully connected to MongoDB!");

    return client;
  } catch (error) {
    console.error("MongoDB connection failed:", error);
    throw error;
  }
}

const mongoClient = await connectToMongoDB();
const database = mongoClient.db("MediSync-Care_DB");
app.locals.database = database;

// Initialize Better Auth
const auth = createAuth(database);

// Better Auth handler (Express 5)
// IMPORTANT: Keep this before express.json()
app.all("/api/auth/*splat", toNodeHandler(auth));

// Stripe webhook must receive the original raw request body
app.use(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
);

// JSON middleware for other API routes
app.use(express.json());

/// Doctor routes
app.use("/api/doctors", doctorRoutes(database));

// Patient routes
app.use("/api/patient", patientRoutes(database, mongoClient));

// Slots routes
app.use("/api/slots", slotRoutes(database, mongoClient));

// Payment Routes
app.use("/api/payments", paymentRoutes(database, stripe, mongoClient));

// Analytics Routes
app.use("/api/analytics", analyticsRoutes(database));

// Operator Routes
app.use("/api/operator", operatorRoutes(database));

// Contact Routes
app.use("/api/contact", contactRoutes(database));

// Admin Routes
app.use("/api/admin", adminRoutes(database));

// AI Assistant Routes
app.use("/api/ai", aiRoutes);

// Database collections
const doctorsCollection = database.collection("doctors");
const slotsCollection = database.collection("slots");
const slotLocksCollection = database.collection("slotLocks");
const appointmentsCollection = database.collection("appointments");
const paymentsCollection = database.collection("payments");
const reviewsCollection = database.collection("reviews");
const prescriptionsCollection = database.collection("prescriptions");

// Create database indexes
async function createDatabaseIndexes() {
  try {
    await Promise.all([
      doctorsCollection.createIndex({ userId: 1 }, { unique: true }),
      doctorsCollection.createIndex({ department: 1 }),
      doctorsCollection.createIndex({ location: 1 }),
      doctorsCollection.createIndex({ consultationFee: 1 }),

      slotsCollection.createIndex(
        { doctorId: 1, date: 1, startTime: 1 },
        { unique: true },
      ),

      appointmentsCollection.createIndex({ patientId: 1 }),
      appointmentsCollection.createIndex({ doctorId: 1, date: 1 }),
      appointmentsCollection.createIndex({ status: 1 }),

      paymentsCollection.createIndex({ transactionId: 1 }, { unique: true }),

      reviewsCollection.createIndex({ appointmentId: 1 }, { unique: true }),

      prescriptionsCollection.createIndex(
        { appointmentId: 1 },
        { unique: true },
      ),
    ]);
    await slotLocksCollection.updateOne(
      { _id: "slot-creation-lock" },
      {
        $setOnInsert: {
          sequence: 0,
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );

    console.log("MediSync database indexes created successfully!");
  } catch (error) {
    console.error("Database index creation failed:", error);
    throw error;
  }
}

await createDatabaseIndexes();

// Root route
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "MediSync API is running successfully!",
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`MediSync server listening on port ${PORT}`);
});

export { database };
export default app;
