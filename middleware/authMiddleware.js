
import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";

const jwks = createRemoteJWKSet(
  new URL(`${process.env.BETTER_AUTH_URL}/api/auth/jwks`)
);

export async function authenticateUser(req, res, next) {
  try {
    const authorization = req.headers.authorization;

    if (!authorization?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
    }

    const token = authorization.split(" ")[1];

    const { payload } = await jwtVerify(token, jwks, {
      issuer: process.env.BETTER_AUTH_URL,
      audience: process.env.BETTER_AUTH_URL,
      algorithms: ["EdDSA"],
    });

    if (!payload.id || !payload.email || !payload.role) {
      return res.status(401).json({
        success: false,
        message: "Invalid authentication token.",
      });
    }

    // Get the latest user information from MongoDB
    const database = req.app.locals.database;

    if (!database || !ObjectId.isValid(payload.id)) {
      return res.status(500).json({
        success: false,
        message: "Authentication service unavailable.",
      });
    }

    const user = await database.collection("user").findOne({
      _id: new ObjectId(payload.id),
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User account not found.",
      });
    }

    // Reject suspended accounts
    if (user.isActive === false) {
      return res.status(403).json({
        success: false,
        message: "Your account has been suspended.",
      });
    }

    // Always use the latest database role
    req.user = {
      id: payload.id,
      email: user.email,
      role: user.role,
    };

    next();
  } catch (error) {
    console.error("JWT verification failed:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token.",
    });
  }
}

export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource.",
      });
    }

    next();
  };
}
