import nodemailer from "nodemailer";
import "dotenv/config";

export const verifyEmail = async (token, email) => {
  // Check if environment variables are defined to prevent configuration errors
  if (!process.env.USER_MAIL || !process.env.USER_PASS) {
    throw new Error("Missing email credentials in environment variables");
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.USER_MAIL,
      pass: process.env.USER_PASS,
    },
  });

  await transporter.verify();

  // Use an environment variable for your client URL.
  // This must be the front-end origin, not the backend API URL.
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(clientUrl)) {
    throw new Error(
      "Invalid CLIENT_URL environment variable. It must include the front-end origin, e.g. https://your-app.vercel.app",
    );
  }

  const verificationLink = `${clientUrl}/verify/${token}`;
  console.log("Verification link generated:", verificationLink);

  const mailConfigurations = {
    from: `"CoreFlow Team" <${process.env.USER_MAIL}>`,
    to: email,
    subject: "Verify Your Email - CoreFlow",
    text: `Hi There,

You have recently registered an account on CoreFlow. Please follow the link below to verify your email address:

${verificationLink}

This link will expire in 10 minutes. If you did not create an account, please ignore this email.

Thanks,
The CoreFlow Team`,
    html: `
      <div style="font-family: Arial, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, sans-serif; max-width: 520px; margin: auto; padding: 28px 24px; border: 1px solid #e6e6e6; border-radius: 10px; background-color: #ffffff; color: #1f2937;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="color: #00d2ff; margin: 0; font-size: 24px; font-weight: 700; letter-spacing: -0.5px;">CoreFlow</h2>
          <p style="color: #6b7280; font-size: 13px; margin: 4px 0 0 0;">Account Verification</p>
        </div>
        
        <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px 0;">Hello,</p>
        <p style="font-size: 15px; line-height: 1.6; margin: 0 0 24px 0;">
          Thank you for signing up for <strong>CoreFlow</strong>. To complete your registration and activate your account, please verify your email address by clicking the button below:
        </p>

        <div style="text-align: center; margin: 32px 0;">
          <a href="${verificationLink}" target="_blank" style="display: inline-block; background-color: #00d2ff; color: #000000; font-weight: 600; font-size: 15px; padding: 12px 32px; border-radius: 6px; text-decoration: none; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
            Verify Email Address
          </a>
        </div>

        <p style="color: #6b7280; font-size: 13px; line-height: 1.5; margin: 0 0 8px 0;">
          Or copy and paste this URL into your browser:
        </p>
        <p style="font-size: 12px; line-height: 1.5; word-break: break-all; margin: 0 0 24px 0;">
          <a href="${verificationLink}" style="color: #0284c7; text-decoration: underline;">${verificationLink}</a>
        </p>

        <p style="color: #9ca3af; font-size: 12px; margin: 0 0 20px 0;">
          This link will expire in <strong>10 minutes</strong>.
        </p>

        <hr style="border: 0; border-top: 1px solid #e5e7eb; margin: 20px 0;">
        <p style="color: #9ca3af; font-size: 11px; text-align: center; margin: 0;">
          If you did not create an account with CoreFlow, you can safely ignore this email.
        </p>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailConfigurations);
    console.log("Email Sent Successfully: ", info.messageId);
    return info;
  } catch (error) {
    console.error("Error sending email: ", error);
    throw new Error(`Email sending failed: ${error.message}`);
  }
};


export const sendOTPMail = async (otp, email) => {
  // 1. Validate environment variables before creating transport
  if (!process.env.USER_MAIL || !process.env.USER_PASS) {
    throw new Error("Missing email credentials in environment variables");
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.USER_MAIL,
      pass: process.env.USER_PASS,
    },
  });

  await transporter.verify();

  const mailConfigurations = {
    // 2. Wrap sender name and email together
    from: `"CoreFlow Security" <${process.env.USER_MAIL}>`,
    to: email,
    subject: "Password Reset OTP",
    text: `Your OTP for password reset is: ${otp}. It expires in 10 minutes. If you did not request this, please ignore this email.`,
    // 3. Professional HTML template layout
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 500px; margin: auto; padding: 20px; border: 1px solid #e6e6e6; border-radius: 8px;">
        <h2 style="color: #00d2ff; text-align: center;">CoreFlow Security</h2>
        <p>Hello,</p>
        <p>You have requested a password reset for your CoreFlow workspace. Please use the One-Time Password (OTP) below to proceed:</p>
        <div style="text-align: center; margin: 30px 0;">
          <span style="font-size: 24px; font-weight: bold; color: #ffffff; background-color: #161616; padding: 12px 24px; border-radius: 6px; letter-spacing: 4px; border: 1px solid #262626;">
            ${otp}
          </span>
        </div>
        <p style="color: #525252; font-size: 12px;">This OTP will expire in <strong>10 minutes</strong>. Do not share this code with anyone.</p>
        <hr style="border: 0; border-top: 1px solid #262626; margin: 20px 0;">
        <p style="color: #525252; font-size: 10px; text-align: center;">If you did not request this password reset, please ignore this email.</p>
      </div>
    `,
  };

  try {
    // 4. Await the promise-based sendMail
    const info = await transporter.sendMail(mailConfigurations);
    console.log("OTP Sent Successfully: ", info.messageId);
    return info;
  } catch (error) {
    console.error("Error sending OTP email: ", error);
    throw new Error(`Failed to send OTP email: ${error.message}`);
  }
};