import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import type { SessionUser } from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const sessionUser = session?.user as SessionUser | undefined;

    if (!sessionUser?.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { requestId } = await request.json();

    if (!requestId || typeof requestId !== "number") {
      return NextResponse.json({ error: "Invalid request ID" }, { status: 400 });
    }

    // Get the blood request details
    const bloodRequest = await prisma.bloodRequest.findUnique({
      where: { id: requestId },
      include: {
        user: {
          select: {
            username: true,
            name: true,
          },
        },
        division: true,
        district: true,
        upazila: true,
      },
    });

    if (!bloodRequest) {
      return NextResponse.json({ error: "Blood request not found" }, { status: 404 });
    }

    // Find nearby donors who meet the criteria
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

    // Get donors who are:
    // 1. Approved donors
    // 2. Have consented to email notifications
    // 3. Haven't donated in the last 90 days
    // 4. Are in the same division/district/upazila or nearby
    const nearbyDonors = await prisma.donorApplication.findMany({
      where: {
        status: "Approved",
        readyForUrgentDonation: true,
        consentToSharePhone: true, // Using this as proxy for email consent
        OR: [
          { lastDonationDate: { lt: ninetyDaysAgo } },
          { lastDonationDate: null },
        ],
        user: {
          bloodGroup: bloodRequest.bloodGroup,
          // Location matching - prioritize same upazila, then district, then division
          OR: [
            { upazilaId: bloodRequest.upazilaId },
            { districtId: bloodRequest.districtId },
            { divisionId: bloodRequest.divisionId },
          ],
        },
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            username: true,
            name: true,
            bloodGroup: true,
            phone: true,
            division: { select: { name: true } },
            district: { select: { name: true } },
            upazila: { select: { name: true } },
          },
        },
      },
      take: 50, // Limit to prevent spam
    });

    if (nearbyDonors.length === 0) {
      return NextResponse.json({ error: "No eligible donors found nearby" }, { status: 404 });
    }

    // Send emails to donors
    const emailPromises = nearbyDonors.map(async (donor) => {
      const donorName = donor.user.name || donor.user.username;
      const patientName = bloodRequest.patientName;
      const hospitalName = bloodRequest.hospitalName;
      const location = [
        bloodRequest.upazila?.name,
        bloodRequest.district?.name,
        bloodRequest.division?.name,
      ].filter(Boolean).join(", ");

      const subject = `Urgent Blood Donation Request - ${bloodRequest.bloodGroup} Needed`;
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #dc2626;">Urgent Blood Donation Request</h2>
          <p>Dear ${donorName},</p>
          <p>We urgently need <strong>${bloodRequest.bloodGroup}</strong> blood for <strong>${patientName}</strong> at <strong>${hospitalName}</strong>.</p>
          <p><strong>Location:</strong> ${location}</p>
          <p><strong>Required by:</strong> ${new Date(bloodRequest.requiredDate).toLocaleDateString()}</p>
          <p><strong>Urgency:</strong> ${bloodRequest.urgencyStatus}</p>
          <p><strong>Reason:</strong> ${bloodRequest.reason}</p>
          <p><strong>Amount needed:</strong> ${bloodRequest.amountNeeded} bags</p>
          <p>Your blood type matches and you're in a nearby location. Your donation could save a life!</p>
          <div style="background-color: #fef2f2; padding: 15px; border-radius: 5px; margin: 20px 0;">
            <p style="margin: 0;"><strong>Patient Contact:</strong> ${bloodRequest.user.name || bloodRequest.user.username}</p>
          </div>
          <p>Please contact the patient or hospital directly to coordinate donation.</p>
          <p>Thank you for your generosity!</p>
          <p>Best regards,<br>Lifedrop Team</p>
        </div>
      `;

      return sendEmail({
        to: donor.user.email,
        subject,
        html,
      });
    });

    // Wait for all emails to be sent
    await Promise.allSettled(emailPromises);

    return NextResponse.json({
      success: true,
      message: `Emails sent to ${nearbyDonors.length} nearby donors`,
    });

  } catch (error) {
    console.error("Error sending emails to nearby donors:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}