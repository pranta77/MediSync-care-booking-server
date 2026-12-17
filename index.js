import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";

const app = express();
const PORT = process.env.PORT || 5000;

app.use(express.json());
app.use(cors());

// MongoDB connection
const client = new MongoClient(process.env.MONGODB_URI);
export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
    throw err;
  }
}

const mongoClient = await connectToMongoDB();
const database = mongoClient.db("MediSync-Care_DB");

// Root route
app.get("/", (req, res) => {
  res.send("Hello medisync-care-booking-server");
});

app.listen(PORT, () => {
  console.log("Medisync-Care server listening on port " + PORT);
});
export default app;
