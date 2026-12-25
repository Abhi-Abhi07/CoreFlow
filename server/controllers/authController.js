import { User } from "../models/userModel.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import "dotenv/config";
import { verifyEmail } from "../utils/emailUtils.js";
import { Session } from '../models/sessionModel.js'
import { sendOTPMail } from "../utils/emailUtils.js";

export const getRefreshCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  };
};

export const getClearCookieOptions = () => {
  const { maxAge, ...options } = getRefreshCookieOptions();
  return options;
};

export const hashToken = (token) => {
  return crypto.createHash("sha256").update(token).digest("hex");
};

const sanitizeUser = (user) => {
  const userResponse = user.toObject ? user.toObject() : { ...user };
  delete userResponse.password;
  delete userResponse.otp;
  delete userResponse.otpExpiry;
  delete userResponse.otpAttempts;
  delete userResponse.emailVerificationToken;
  return userResponse;
};

export const register = async (req, res) => {
  try {
    const { firstName, lastName, email, password } = req.body;
    
    // 400: Missing required fields
    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required!",
      });
    }

    const user = await User.findOne({ email });
    // 400: Resource conflict (User already exists)
    if (user) {
      return res.status(400).json({
        success: false,
        message: "User already exists!",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = await User.create({
      firstName,
      lastName,
      email,
      password: hashedPassword,
    });
    
    const emailVerificationToken = jwt.sign(
      { id: newUser._id, type: "email_verify" },
      process.env.SECRET_KEY,
      { expiresIn: "10m" }
    );

    try {
      await verifyEmail(emailVerificationToken, email);
    } catch (mailError) {
      console.error("Verification email failed:", mailError.message);
      await User.findByIdAndDelete(newUser._id);
      return res.status(500).json({
        success: false,
        message: "Unable to send verification email. Please try again later.",
      });
    }

    newUser.emailVerificationToken = hashToken(emailVerificationToken);
    await newUser.save();

    // 201: Successfully created a resource
    return res.status(201).json({
      success: true,
      message: "User registered successfully! Please verify your email.",
    });
    
  } catch (error) {
    // 500: Server error
    console.log(error)
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const verify = async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(400).json({
        success: false,
        message: "Authorization token missing or invalid",
      });
    }

    const emailVerificationToken = authHeader.split(" ")[1];
    let decoded;

    try {
      decoded = jwt.verify(emailVerificationToken, process.env.SECRET_KEY);
    } catch (error) {
      if (error.name === "TokenExpiredError") {
        return res.status(401).json({ // 401 for expired authentication tokens
          success: false,
          message: "The registration token has expired. Please request a new verification link.",
        });
      }
      return res.status(400).json({
        success: false,
        message: "Token verification failed",
      });
    }
    if (decoded.type !== "email_verify") {
      return res.status(400).json({
        success: false,
        message: "Invalid verification token type",
      });
    }

    const user = await User.findById(decoded.id).select("+emailVerificationToken");
    if (!user) {
      return res.status(404).json({ // 404: Resource not found instead of 400
        success: false,
        message: "User not found",
      });
    }

    // Check if the user is already verified to avoid unnecessary DB updates
    if (user.isVerified) {
      return res.status(200).json({
        success: true,
        message: "User is already verified",
      });
    }

    const incomingTokenHash = hashToken(emailVerificationToken);
    if (!user.emailVerificationToken || user.emailVerificationToken !== incomingTokenHash) {
      return res.status(400).json({
        success: false,
        message: "This verification link is invalid or has been replaced by a newer link.",
      });
    }

    user.emailVerificationToken = null;
    user.isVerified = true;
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Email verification successful",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const reVerify = async (req, res) => {
  try {
    let email = req.body.email;

    // Optional: If email isn't in body, try to get it from the expired token
    if (!email && req.headers.authorization) {
      const expiredToken = req.headers.authorization.split(" ")[1];
      const decoded = jwt.decode(expiredToken); // decode() doesn't throw on expiration
      if (decoded && decoded.id) {
        const userById = await User.findById(decoded.id);
        email = userById?.email;
      }
    }

    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required." });
    }

    const user = await User.findOne({ email });
    
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    if (user.isVerified) {
      return res.status(400).json({ success: false, message: "User is already verified." });
    }

    // Generate new token
    const newEmailVerificationToken = jwt.sign(
      { id: user._id, type: "email_verify" },
      process.env.SECRET_KEY,
      { expiresIn: "10m" }
    );

    // Send the email (ensure verifyEmail is correctly imported and configured)
    await verifyEmail(newEmailVerificationToken, user.email);

    user.emailVerificationToken = hashToken(newEmailVerificationToken); // Update stored token hash
    await user.save();

    return res.status(200).json({
      success: true,
      message: "A fresh verification link has been sent to your email.",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    const existingUser = await User.findOne({ email }).select("+password");
    if (!existingUser) {
      return res.status(400).json({
        success: false,
        message: "Invalid Credentials",
      });
    }

    const isPasswordValid = await bcrypt.compare(
      password,
      existingUser.password,
    );
    if (!isPasswordValid) {
      return res.status(400).json({
        success: false,
        message: "Invalid Credentials",
      });
    }

    if (!existingUser.isVerified) {
      return res.status(400).json({
        success: false,
        message: "Verify your account then login",
      });
    }

    // Tokens generated
    const accessToken = jwt.sign(
      { id: existingUser._id, type: "access" },
      process.env.SECRET_KEY,
      { expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "15m" },
    );
    const refreshToken = jwt.sign(
      { id: existingUser._id, type: "refresh" },
      process.env.REFRESH_TOKEN_SECRET,
      { expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "30d" },
    );

    // Compute SHA-256 hash of the refresh token to persist securely
    const refreshTokenHash = hashToken(refreshToken);
    const sessionExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

    // Create a new Session record in the database
    await Session.create({
      userId: existingUser._id,
      refreshTokenHash,
      userAgent: req.headers["user-agent"] || "",
      ipAddress: req.ip || "",
      lastUsedAt: new Date(),
      expiresAt: sessionExpiry,
    });

    // Update user state
    existingUser.isLoggedIn = true;
    await existingUser.save();

    // Exclude sensitive fields from the response
    const userResponse = sanitizeUser(existingUser);

    // Set HTTP-only secure cookie for the refresh token
    res.cookie("refreshToken", refreshToken, getRefreshCookieOptions());

    return res.status(200).json({
      success: true,
      message: `Welcome back ${existingUser.firstName}`,
      user: userResponse,
      accessToken,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const refreshToken = async (req, res) => {
  try {
    const rawRefreshToken = req.cookies?.refreshToken;

    if (!rawRefreshToken) {
      return res.status(401).json({
        success: false,
        message: "Refresh token is missing. Please log in.",
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(rawRefreshToken, process.env.REFRESH_TOKEN_SECRET);
    } catch (err) {
      res.clearCookie("refreshToken", getClearCookieOptions());
      return res.status(401).json({
        success: false,
        message: "Refresh token expired or invalid. Please log in again.",
      });
    }

    if (decoded.type && decoded.type !== "refresh") {
      res.clearCookie("refreshToken", getClearCookieOptions());
      return res.status(401).json({
        success: false,
        message: "Invalid refresh token type.",
      });
    }

    const incomingHash = hashToken(rawRefreshToken);
    const existingSession = await Session.findOne({ refreshTokenHash: incomingHash });

    // Reuse detection: If token was cryptographically valid, but not in DB, it may be a replayed/stolen token
    if (!existingSession) {
      console.warn(`[Security Alert] Refresh token reuse detected for user ${decoded.id}. Invalidating all sessions.`);
      await Session.deleteMany({ userId: decoded.id });
      res.clearCookie("refreshToken", getClearCookieOptions());
      return res.status(403).json({
        success: false,
        message: "Security warning: Token reuse detected. All sessions invalidated.",
      });
    }

    const user = await User.findById(decoded.id);
    if (!user) {
      await Session.deleteMany({ userId: decoded.id });
      res.clearCookie("refreshToken", getClearCookieOptions());
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    // Refresh Token Rotation (RTR): Generate new Access Token AND new Refresh Token
    const newAccessToken = jwt.sign(
      { id: user._id, type: "access" },
      process.env.SECRET_KEY,
      { expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "15m" },
    );

    const newRefreshToken = jwt.sign(
      { id: user._id, type: "refresh" },
      process.env.REFRESH_TOKEN_SECRET,
      { expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "30d" },
    );

    const newRefreshTokenHash = hashToken(newRefreshToken);

    // Update existing session record in DB
    existingSession.refreshTokenHash = newRefreshTokenHash;
    existingSession.expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    existingSession.userAgent = req.headers["user-agent"] || "";
    existingSession.ipAddress = req.ip || "";
    existingSession.lastUsedAt = new Date();
    await existingSession.save();

    // Set rotated cookie
    res.cookie("refreshToken", newRefreshToken, getRefreshCookieOptions());

    return res.status(200).json({
      success: true,
      accessToken: newAccessToken,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const logout = async (req, res) => {
  try {
    const rawRefreshToken = req.cookies?.refreshToken;
    let userId = req.id || (req.user && req.user._id);

    // Delete session associated with this refresh token
    if (rawRefreshToken) {
      const incomingHash = hashToken(rawRefreshToken);
      await Session.deleteOne({ refreshTokenHash: incomingHash });
      
      if (!userId) {
        try {
          const decoded = jwt.decode(rawRefreshToken);
          if (decoded && decoded.id) {
            userId = decoded.id;
          }
        } catch {
          // ignore decode errors
        }
      }
    } else if (userId) {
      await Session.deleteMany({ userId });
    }

    if (userId) {
      const remainingSessions = await Session.countDocuments({ userId });
      if (remainingSessions === 0) {
        await User.findByIdAndUpdate(userId, { isLoggedIn: false });
      }
    }

    // Clear authentication cookie
    res.clearCookie("refreshToken", getClearCookieOptions());

    return res.status(200).json({
      success: true,
      message: "User logged out successfully",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const forgotPassword = async (req, res) => {
  try {
    let { email } = req.body;
    email = email?.trim().toLowerCase();

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    const genericMessage = "If the email exists in our system, an OTP has been sent.";
    const user = await User.findOne({ email });
    
    // Security improvement: Prevent email enumeration with identical responses
    if (!user) {
      return res.status(200).json({
        success: true,
        message: genericMessage,
      });
    }

    // Generate cryptographically secure 6-digit numeric OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // add 10 min

    user.otp = hashToken(otp);
    user.otpExpiry = otpExpiry;
    user.otpAttempts = 0;
    
    await user.save();
    await sendOTPMail(otp, email);

    return res.status(200).json({
      success: true,
      message: genericMessage,
    });
  } catch (error) {
    console.error("Forgot Password Error: ", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const verifyOTP = async (req, res) => {
  try {
    const { otp } = req.body;
    let email = req.params.email;
    email = email?.trim().toLowerCase();

    if (!otp) {
      return res.status(400).json({
        success: false,
        message: "OTP is required",
      });
    }

    const user = await User.findOne({ email }).select("+otp +otpExpiry +otpAttempts");
    if (!user) {
      return res.status(404).json({ // 404 Not Found is more standard
        success: false,
        message: "User not found",
      });
    }

    if (!user.otp || !user.otpExpiry) {
      return res.status(400).json({
        success: false,
        message: "OTP is not generated or already verified",
      });
    }

    // Check if OTP has expired
    if (user.otpExpiry < new Date()) {
      user.otp = null;
      user.otpExpiry = null;
      user.otpAttempts = 0;
      await user.save();
      return res.status(400).json({
        success: false,
        message: "OTP has expired. Please request a new one.",
      });
    }

    // Check if max OTP attempts exceeded
    if ((user.otpAttempts || 0) >= 5) {
      user.otp = null;
      user.otpExpiry = null;
      user.otpAttempts = 0;
      await user.save();
      return res.status(429).json({
        success: false,
        message: "Too many invalid OTP attempts. Please request a new OTP.",
      });
    }

    // Check if hashed OTP matches
    if (user.otp !== hashToken(String(otp).trim())) {
      user.otpAttempts = (user.otpAttempts || 0) + 1;
      if (user.otpAttempts >= 5) {
        user.otp = null;
        user.otpExpiry = null;
        user.otpAttempts = 0;
        await user.save();
        return res.status(429).json({
          success: false,
          message: "Too many invalid OTP attempts. Please request a new OTP.",
        });
      }
      await user.save();
      return res.status(400).json({
        success: false,
        message: "OTP is invalid",
      });
    }

    // Clear the OTP fields
    user.otp = null;
    user.otpExpiry = null;
    user.otpAttempts = 0;
    await user.save();

    // Issue short-lived signed reset token proving OTP verification
    const resetToken = jwt.sign(
      { id: user._id, type: "password_reset" },
      process.env.SECRET_KEY,
      { expiresIn: "10m" }
    );

    return res.status(200).json({
      success: true,
      message: "OTP verified successfully",
      resetToken,
    });
  } catch (error) {
    console.error("Verify OTP Error: ", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const changePassword = async (req, res) => {
  try {
    const { newPassword, confirmPassword, resetToken: bodyResetToken } = req.body;
    let email = req.params.email; // Make sure your route has /change-password/:email
    email = email?.trim().toLowerCase();

    const authHeader = req.headers.authorization;
    const resetToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : bodyResetToken;

    if (!resetToken) {
      return res.status(401).json({
        success: false,
        message: "Password reset token is required. Please verify OTP first.",
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(resetToken, process.env.SECRET_KEY);
    } catch (error) {
      return res.status(401).json({
        success: false,
        message:
          error.name === "TokenExpiredError"
            ? "Password reset session expired. Please verify OTP again."
            : "Invalid password reset token.",
      });
    }

    if (decoded.type !== "password_reset") {
      return res.status(403).json({
        success: false,
        message: "Invalid token type for password reset.",
      });
    }

    if (!newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ // 404 Not Found is more standard
        success: false,
        message: "User not found",
      });
    }

    if (decoded.id !== user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "Reset token does not match this account.",
      });
    }

    // Optional: Add a minimum length constraint
    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters long",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedPassword;
    await user.save();

    // Security improvement: Terminate active sessions on other devices when password changes
    await Session.deleteMany({ userId: user._id });
    user.isLoggedIn = false; // Update login status
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Password changed successfully. Please log in again.",
    });
  } catch (error) {
    console.error("Change Password Error: ", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};