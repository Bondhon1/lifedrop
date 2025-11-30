import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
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

    // Check if Zapier webhook is configured
    const zapierWebhookUrl = process.env.ZAPIER_WEBHOOK_URL;

    if (!zapierWebhookUrl) {
      return NextResponse.json({
        error: "Facebook integration not configured. Please set ZAPIER_WEBHOOK_URL environment variable."
      }, { status: 500 });
    }

    // Create the post content in the requested format
    const patientName = bloodRequest.patientName;
    const bloodType = bloodRequest.bloodGroup;
    const requestedBy = bloodRequest.user.name || bloodRequest.user.username;
    const hospitalName = bloodRequest.hospitalName;
    const location = bloodRequest.location || [
      bloodRequest.upazila?.name,
      bloodRequest.district?.name,
      bloodRequest.division?.name,
    ].filter(Boolean).join(", ");
    
    const neededBy = new Date(bloodRequest.requiredDate).toLocaleDateString('en-US');
    const status = bloodRequest.status;
    const donorsPledged = `${bloodRequest.donorsAssigned}/${bloodRequest.amountNeeded}`;

    const postMessage = `🩸 URGENT BLOOD DONATION NEEDED 🩸

Patient: ${patientName}
Blood Type: ${bloodType}
Requested by: ${requestedBy}

🏥 Hospital: ${hospitalName}
📍 Location: ${location}
⏰ Needed by: ${neededBy}

Status: ${status}
Donors pledged: ${donorsPledged}

Every donation saves a life! Please share to help reach more donors.

#BloodDonation #SaveLives #LifeDrop #Dhaka #Bangladesh`;

    // Create the post URL for linking
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
    const postUrl = `${baseUrl}/requests/${requestId}`;

    // Prepare the webhook payload with website logo
    const payload: any = {
      message: postMessage,
      link: postUrl,
      image: `https://www.lifedrop.live/logo.png`, // Website logo for consistent branding
    };

    try {
      // Send to Zapier webhook for Facebook posting
      const zapierResponse = await fetch(zapierWebhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!zapierResponse.ok) {
        const errorText = await zapierResponse.text();
        console.error("Zapier webhook error:", errorText);
        return NextResponse.json({
          error: `Failed to send to Zapier: ${zapierResponse.status} ${zapierResponse.statusText}`
        }, { status: 500 });
      }

      const responseData = await zapierResponse.json();

      return NextResponse.json({
        success: true,
        message: "Successfully sent to Zapier for Facebook sharing",
        zapierResponse: responseData,
      });

    } catch (webhookError) {
      console.error("Zapier webhook request failed:", webhookError);
      return NextResponse.json({
        error: "Failed to connect to Zapier webhook"
      }, { status: 500 });
    }

  } catch (error) {
    console.error("Error sharing to Facebook:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}