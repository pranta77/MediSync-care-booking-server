import express from "express";
import { ObjectId } from "mongodb";
import { authenticateUser } from "../middleware/authMiddleware.js";

const router = express.Router();

export default function paymentRoutes(database, stripe, mongoClient) {
  const appointmentsCollection = database.collection("appointments");
  const paymentsCollection = database.collection("payments");


    // Stripe Webhook
  router.post("/webhook", async (req, res) => {
    const signature = req.headers["stripe-signature"];

    let event;

    // Verify Stripe webhook signature
    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        signature,
        process.env.STRIPE_WEBHOOK_SECRET,
      );
    } catch (error) {
      console.error("Stripe webhook signature error:", error.message);

      return res.status(400).json({
        success: false,
        message: "Invalid Stripe webhook signature.",
      });
    }

    // Handle successful Checkout payments
    if (
      event.type !== "checkout.session.completed" &&
      event.type !== "checkout.session.async_payment_succeeded"
    ) {
      return res.status(200).json({
        success: true,
        message: "Event ignored.",
      });
    }

    const checkoutSession = event.data.object;

    if (
      checkoutSession.mode !== "payment" ||
      checkoutSession.payment_status !== "paid"
    ) {
      return res.status(200).json({
        success: true,
        message: "Payment is not completed yet.",
      });
    }

    const appointmentId = checkoutSession.metadata?.appointmentId;
    const patientId = checkoutSession.metadata?.patientId;

    if (!appointmentId || !patientId || !ObjectId.isValid(appointmentId)) {
      return res.status(200).json({
        success: true,
        message: "Invalid payment metadata. Event ignored.",
      });
    }

    let session;

    try {
      session = mongoClient.startSession();

      await session.withTransaction(async () => {
        const appointment = await appointmentsCollection.findOne(
          {
            _id: new ObjectId(appointmentId),
            patientId,
          },
          { session },
        );

        if (!appointment) {
          throw new Error("Appointment not found.");
        }

        const expectedAmount = Math.round(
          Number(appointment.consultationFee) * 100,
        );

        if (
          checkoutSession.amount_total !== expectedAmount ||
          checkoutSession.currency !== "bdt"
        ) {
          throw new Error("Payment amount or currency mismatch.");
        }

        // Update payment record
        await paymentsCollection.updateOne(
          { transactionId: checkoutSession.id },
          {
            $set: {
              paymentStatus: "Paid",
              paymentIntentId: checkoutSession.payment_intent,
              paidAt: new Date(),
            },
            $setOnInsert: {
              transactionId: checkoutSession.id,
              bookingReference: appointment._id.toString(),
              appointmentId: appointment._id,
              patientId,
              amount: appointment.consultationFee,
              currency: "BDT",
              timestamp: new Date(),
            },
          },
          { upsert: true, session },
        );

        // Update appointment
        const appointmentUpdate = await appointmentsCollection.updateOne(
          {
            _id: appointment._id,
            patientId,
            status: "Pending",
            paymentStatus: "Unpaid",
          },
          {
            $set: {
              paymentStatus: "Paid",
              paidAt: new Date(),
            },
          },
          { session },
        );

        // Allow repeated webhook events safely
        if (appointmentUpdate.modifiedCount !== 1) {
          const alreadyPaid = await appointmentsCollection.findOne(
            {
              _id: appointment._id,
              patientId,
              paymentStatus: "Paid",
            },
            { session },
          );

          if (!alreadyPaid) {
            throw new Error("Appointment could not be updated.");
          }
        }
      });

      return res.status(200).json({
        success: true,
        message: "Stripe payment webhook processed successfully.",
      });
    } catch (error) {
      console.error("Stripe webhook processing error:", error);

      return res.status(500).json({
        success: false,
        message: "Webhook processing failed.",
      });
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  });

  // Create Stripe Checkout Session
  router.post(
    "/create-checkout-session",
    authenticateUser,
    async (req, res) => {
      try {
        if (req.user.role !== "User") {
          return res.status(403).json({
            success: false,
            message: "Patient access only.",
          });
        }

        const { appointmentId } = req.body;

        if (!appointmentId || !ObjectId.isValid(appointmentId)) {
          return res.status(400).json({
            success: false,
            message: "A valid appointment ID is required.",
          });
        }

        // Find the appointment belonging to the logged-in patient
        const appointment = await appointmentsCollection.findOne({
          _id: new ObjectId(appointmentId),
          patientId: req.user.id,
          status: "Pending",
          paymentStatus: "Unpaid",
        });

        if (!appointment) {
          return res.status(404).json({
            success: false,
            message: "Unpaid appointment not found.",
          });
        }

        const amount = Number(appointment.consultationFee);

        if (!Number.isFinite(amount) || amount <= 0) {
          return res.status(400).json({
            success: false,
            message: "Invalid consultation fee.",
          });
        }

        // Create Stripe Checkout Session
        const checkoutSession = await stripe.checkout.sessions.create({
          mode: "payment",

          customer_email: req.user.email,

          line_items: [
            {
              price_data: {
                currency: "bdt",
                product_data: {
                  name: `Consultation with ${appointment.doctorName}`,
                  description: `${appointment.department} | ${appointment.date} | ${appointment.startTime}`,
                },
                unit_amount: Math.round(amount * 100),
              },
              quantity: 1,
            },
          ],

          metadata: {
            appointmentId: appointment._id.toString(),
            patientId: req.user.id,
          },

          payment_intent_data: {
            metadata: {
              appointmentId: appointment._id.toString(),
              patientId: req.user.id,
            },
          },

          success_url: `${process.env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${process.env.CLIENT_URL}/payment/cancel?appointment_id=${appointment._id}`,
        });

        // Save the payment reference in MongoDB
        await paymentsCollection.updateOne(
          { transactionId: checkoutSession.id },
          {
            $setOnInsert: {
              transactionId: checkoutSession.id,
              bookingReference: appointment._id.toString(),
              appointmentId: appointment._id,
              patientId: req.user.id,
              amount,
              currency: "BDT",
              paymentStatus: "Unpaid",
              timestamp: new Date(),
            },
          },
          { upsert: true },
        );

        return res.status(200).json({
          success: true,
          message: "Checkout session created successfully.",
          checkoutUrl: checkoutSession.url,
        });
      } catch (error) {
        console.error("Stripe checkout error:", error);

        return res.status(500).json({
          success: false,
          message: "Failed to create payment session.",
        });
      }
    },
  );

  // Verify Stripe Checkout payment
  router.post("/verify-session", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "User") {
        return res.status(403).json({
          success: false,
          message: "Only patients can verify payments.",
        });
      }

      const { sessionId } = req.body;

      if (!sessionId || typeof sessionId !== "string") {
        return res.status(400).json({
          success: false,
          message: "Valid Stripe session ID is required.",
        });
      }

      // Retrieve the actual session from Stripe
      const session = await stripe.checkout.sessions.retrieve(sessionId);

      if (
        session.mode !== "payment" ||
        session.status !== "complete" ||
        session.payment_status !== "paid"
      ) {
        return res.status(400).json({
          success: false,
          message: "Payment has not been completed.",
        });
      }

      const appointmentId = session.metadata?.appointmentId;
      const patientId = session.metadata?.patientId;

      if (
        !appointmentId ||
        patientId !== req.user.id ||
        !ObjectId.isValid(appointmentId)
      ) {
        return res.status(403).json({
          success: false,
          message: "Payment information does not match the patient.",
        });
      }

      // Find the patient's appointment
      const appointment = await appointmentsCollection.findOne({
        _id: new ObjectId(appointmentId),
        patientId: req.user.id,
      });

      if (!appointment) {
        return res.status(404).json({
          success: false,
          message: "Appointment not found.",
        });
      }

      // Verify the actual payment amount and currency
      const expectedAmount = Math.round(
        Number(appointment.consultationFee) * 100,
      );

      if (
        session.amount_total !== expectedAmount ||
        session.currency !== "bdt"
      ) {
        return res.status(400).json({
          success: false,
          message: "Payment amount or currency does not match.",
        });
      }

      // Find the corresponding payment record
      const payment = await paymentsCollection.findOne({
        transactionId: session.id,
        appointmentId: appointment._id,
        patientId: req.user.id,
      });

      if (!payment) {
        return res.status(404).json({
          success: false,
          message: "Payment record not found.",
        });
      }

      // Make verification idempotent
      if (
        appointment.paymentStatus === "Paid" &&
        payment.paymentStatus === "Paid"
      ) {
        return res.status(200).json({
          success: true,
          message: "Payment already verified.",
          appointmentId: appointment._id,
        });
      }

      if (appointment.status !== "Pending") {
        return res.status(409).json({
          success: false,
          message: "This appointment cannot be paid in its current status.",
        });
      }

      // Update payment record
      await paymentsCollection.updateOne(
        { _id: payment._id },
        {
          $set: {
            paymentStatus: "Paid",
            paymentIntentId: session.payment_intent,
            paidAt: new Date(),
          },
        },
      );

      // Update appointment
      await appointmentsCollection.updateOne(
        {
          _id: appointment._id,
          patientId: req.user.id,
          paymentStatus: "Unpaid",
          status: "Pending",
        },
        {
          $set: {
            paymentStatus: "Paid",
            paidAt: new Date(),
          },
        },
      );

      // Confirm that the appointment was updated
      const updatedAppointment = await appointmentsCollection.findOne({
        _id: appointment._id,
        patientId: req.user.id,
        paymentStatus: "Paid",
      });

      if (!updatedAppointment) {
        return res.status(409).json({
          success: false,
          message:
            "Payment was received, but appointment update needs attention.",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Payment verified successfully!",
        appointmentId: appointment._id,
      });
    } catch (error) {
      console.error("Stripe payment verification error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to verify payment.",
      });
    }
  });

    // Get logged-in patient's payment history
  router.get("/history", authenticateUser, async (req, res) => {
    try {
      if (req.user.role !== "User") {
        return res.status(403).json({
          success: false,
          message: "Patient access only.",
        });
      }

      const payments = await paymentsCollection
        .find({ patientId: req.user.id })
        .sort({ timestamp: -1 })
        .toArray();

      return res.status(200).json({
        success: true,
        totalPayments: payments.length,
        payments,
      });
    } catch (error) {
      console.error("Patient payment history error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to retrieve payment history.",
      });
    }
  });

  return router;
}
