
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { jwt } from "better-auth/plugins";
import { createAuthMiddleware, APIError } from "better-auth/api";

export function createAuth(database) {
  const isProduction = process.env.NODE_ENV === "production";

  return betterAuth({
    database: mongodbAdapter(database),

    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,

    trustedOrigins: [
      "http://localhost:3000",
      "https://medisync-care-booking-client.vercel.app",
    ],

    advanced: {
      defaultCookieAttributes: {
        sameSite: isProduction ? "none" : "lax",
        secure: isProduction,
        httpOnly: true,
      },
    },

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      maxPasswordLength: 128,
    },
    socialProviders: {
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  },
},

   user: {
  additionalFields: {
    role: {
      type: "string",
      required: false,
      defaultValue: "User",
      input: true,
    },
    bio: {
      type: "string",
      required: false,
      input: true,
    },
    phone: {
      type: "string",
      required: false,
      input: true,
    },
  },
},

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-up/email") return;

        const { password, role } = ctx.body || {};

        if (
          typeof password !== "string" ||
          password.length < 6 ||
          !/[A-Z]/.test(password) ||
          !/[a-z]/.test(password)
        ) {
          throw new APIError("BAD_REQUEST", {
            message:
              "Password must contain at least 6 characters, including uppercase and lowercase letters.",
          });
        }

        if (role !== undefined && !["User", "Operator"].includes(role)) {
          throw new APIError("BAD_REQUEST", {
            message: "Invalid account role.",
          });
        }
      }),
    },

    plugins: [
      jwt({
        jwt: {
          definePayload: ({ user }) => ({
            id: user.id,
            email: user.email,
            role: user.role,
          }),
        },
      }),
    ],
  });
}
