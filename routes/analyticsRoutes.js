import express from "express";
import { authenticateUser } from "../middleware/authMiddleware.js";

const router = express.Router();

export default function analyticsRoutes(database) {
  const appointmentsCollection = database.collection("appointments");
  const doctorsCollection = database.collection("doctors");
  const usersCollection = database.collection("user");
  const paymentsCollection = database.collection("payments");

  // Get logged-in operator analytics
  router.get("/operator", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "Operator") {
        return res.status(403).json({
          success: false,
          message: "Operator access only.",
        });
      }

      const today = new Date().toISOString().slice(0, 10);

      // First day of the month, five months before the current month
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setUTCDate(1);
      sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 5);

      const startDate = sixMonthsAgo.toISOString().slice(0, 10);

      // Get appointment statistics
      const summary = await appointmentsCollection
        .aggregate([
          {
            $match: {
              doctorId: req.user.id,
            },
          },
          {
            $group: {
              _id: null,

              totalAppointments: {
                $sum: 1,
              },

              todayAppointments: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$date", today] },
                        { $ne: ["$status", "Cancelled"] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },

              completedAppointments: {
                $sum: {
                  $cond: [{ $eq: ["$status", "Completed"] }, 1, 0],
                },
              },

              totalRevenue: {
                $sum: {
                  $cond: [
                    { $eq: ["$paymentStatus", "Paid"] },
                    "$consultationFee",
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
              todayAppointments: 1,
              completedAppointments: 1,
              totalRevenue: 1,
            },
          },
        ])
        .toArray();

      // Get monthly appointment volume
      const monthlyAppointments = await appointmentsCollection
        .aggregate([
          {
            $match: {
              doctorId: req.user.id,
              date: {
                $gte: startDate,
                $lte: today,
              },
              status: { $ne: "Cancelled" },
            },
          },
          {
            $group: {
              _id: {
                $substrBytes: ["$date", 0, 7],
              },
              totalAppointments: {
                $sum: 1,
              },
            },
          },
          {
            $sort: {
              _id: 1,
            },
          },
          {
            $project: {
              _id: 0,
              month: "$_id",
              totalAppointments: 1,
            },
          },
        ])
        .toArray();

      // Get operator's doctor profile and rating
      const doctor = await doctorsCollection.findOne(
        { userId: req.user.id },
        {
          projection: {
            averageRating: 1,
            totalReviews: 1,
          },
        },
      );

      return res.status(200).json({
        success: true,
        analytics: {
          ...(summary[0] || {
            totalAppointments: 0,
            todayAppointments: 0,
            completedAppointments: 0,
            totalRevenue: 0,
          }),

          averageRating: doctor?.averageRating || 0,
          totalReviews: doctor?.totalReviews || 0,
          monthlyAppointments,
        },
      });
    } catch (error) {
      console.error("Operator analytics error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to retrieve operator analytics.",
      });
    }
  });

  // GET /admin with Admin role
  router.get("/admin", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "Admin") {
        return res.status(403).json({
          success: false,
          message: "Access denied. Admin only.",
        });
      }

      const [totalUsers, revenueResult, activeAppointments, topSpecialties] =
        await Promise.all([
          usersCollection.countDocuments(),

          paymentsCollection
            .aggregate([
              { $match: { paymentStatus: "Paid" } },
              {
                $group: {
                  _id: null,
                  totalRevenue: { $sum: "$amount" },
                },
              },
            ])
            .toArray(),

          appointmentsCollection.countDocuments({
            status: { $nin: ["Completed", "Cancelled"] },
          }),

          doctorsCollection
            .aggregate([
              {
                $match: {
                  status: "approved",
                  isActive: true,
                },
              },
              {
                $group: {
                  _id: "$department",
                  totalDoctors: { $sum: 1 },
                },
              },
              { $sort: { totalDoctors: -1 } },
              { $limit: 5 },
              {
                $project: {
                  _id: 0,
                  specialty: "$_id",
                  totalDoctors: 1,
                },
              },
            ])
            .toArray(),
        ]);

      return res.status(200).json({
        success: true,
        analytics: {
          totalUsers,
          totalRevenue: revenueResult[0]?.totalRevenue || 0,
          activeAppointments,
          topSpecialties,
        },
      });
    } catch (error) {
      console.error("Admin analytics error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load admin analytics.",
      });
    }
  });
  return router;
}
