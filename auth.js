
// import { betterAuth } from "better-auth";
// import { mongodbAdapter } from "@better-auth/mongo-adapter";
// import { jwt } from "better-auth/plugins";

// export function createAuth(database) {
//   return betterAuth({
//     database: mongodbAdapter(database),

//     baseURL: process.env.BETTER_AUTH_URL,
//     secret: process.env.BETTER_AUTH_SECRET,
//     trustedOrigins: ["http://localhost:3000"],

//     emailAndPassword: {
//       enabled: true,
//     },

//     user: {
//       additionalFields: {
//         role: {
//           type: "string",
//           required: false,
//           defaultValue: "User",
//           input: false,
//         },
//       },
//     },

//     plugins: [
//   jwt({
//     jwt: {
//       definePayload: ({ user }) => ({
//         id: user.id,
//         email: user.email,
//         role: user.role,
//       }),
//     },
//   }),
// ],
//   });
// }
