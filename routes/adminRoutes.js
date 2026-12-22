
import express from "express";
import { ObjectId } from "mongodb";
import {
  authenticateUser,
  authorizeRoles,
} from "../middleware/authMiddleware.js";

const router = express.Router();

export default function adminRoutes(database) {
  const usersCollection = database.collection("user");
  const paymentsCollection = database.collection("payments");

  // Get all registered users (Admin only)
  router.get(
    "/users",
    authenticateUser,
    authorizeRoles("Admin"),
    async (req, res) => {
      try {
        const users = await usersCollection
          .find({})
          .project({
            name: 1,
            email: 1,
            role: 1,
            image: 1,
            isActive: 1,
            createdAt: 1,
          })
          .sort({ createdAt: -1 })
          .toArray();

        return res.status(200).json({
          success: true,
          totalUsers: users.length,
          users,
        });
      } catch (error) {
        console.error("Get users error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to retrieve users.",
        });
      }
    }
  );

  // Update a user's role (Admin only)
  router.patch(
    "/users/:userId/role",
    authenticateUser,
    authorizeRoles("Admin"),
    async (req, res) => {
      try {
        const { userId } = req.params;
        const { role } = req.body;

        if (!ObjectId.isValid(userId)) {
          return res.status(400).json({
            success: false,
            message: "Invalid user ID.",
          });
        }

        if (!["User", "Operator", "Admin"].includes(role)) {
          return res.status(400).json({
            success: false,
            message: "Invalid user role.",
          });
        }

        if (userId === req.user.id) {
          return res.status(400).json({
            success: false,
            message: "You cannot change your own role.",
          });
        }

        const result = await usersCollection.updateOne(
          { _id: new ObjectId(userId) },
          {
            $set: {
              role,
              updatedAt: new Date(),
            },
          }
        );

        if (result.matchedCount === 0) {
          return res.status(404).json({
            success: false,
            message: "User not found.",
          });
        }

        return res.status(200).json({
          success: true,
          message: "User role updated successfully.",
        });
      } catch (error) {
        console.error("Update user role error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to update user role.",
        });
      }
    }
  );


  // Get all payment transactions (Admin only)
  router.get(
    "/transactions",
    authenticateUser,
    authorizeRoles("Admin"),
    async (req, res) => {
      try {
        const transactions = await paymentsCollection
          .find({})
          .sort({ timestamp: -1 })
          .toArray();

        const paidTransactions = transactions.filter(
          (payment) => payment.paymentStatus === "Paid"
        );

        const unpaidTransactions = transactions.filter(
          (payment) => payment.paymentStatus === "Unpaid"
        );

        const totalRevenue = paidTransactions.reduce(
          (total, payment) => total + Number(payment.amount || 0),
          0
        );

        return res.status(200).json({
          success: true,
          totalTransactions: transactions.length,
          paidTransactions: paidTransactions.length,
          unpaidTransactions: unpaidTransactions.length,
          totalRevenue,
          transactions,
        });
      } catch (error) {
        console.error("Get transactions error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to retrieve transactions.",
        });
      }
    }
  );


  return router;
}
