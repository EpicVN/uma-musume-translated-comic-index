import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_COOKIE_OPTIONS,
  authenticateAdminPassword,
  createAdminSessionToken,
  getAdminSession,
  hasConfiguredAdminSecret,
  hasSeparateOwnerSecret,
} from "@/lib/admin-auth";

export async function GET() {
  const session = await getAdminSession();
  return NextResponse.json({
    authenticated: session !== null,
    role: session?.role || null,
    actorName: session?.actorName || null,
    configured: hasConfiguredAdminSecret(),
    hasSeparateOwnerSecret: hasSeparateOwnerSecret(),
  });
}

export async function POST(request: NextRequest) {
  try {
    if (!hasConfiguredAdminSecret()) {
      return NextResponse.json(
        {
          error:
            "Admin secret is not configured. Set ADMIN_SECRET (and optionally OWNER_SECRET) in environment variables.",
        },
        { status: 500 }
      );
    }

    const body = await request.json();
    const password = typeof body?.password === "string" ? body.password : "";
    const actorName = typeof body?.actorName === "string" ? body.actorName : "";

    const session = authenticateAdminPassword(password, actorName);
    if (!session) {
      return NextResponse.json(
        { error: "Invalid passphrase. Please try again." },
        { status: 401 }
      );
    }

    const token = createAdminSessionToken(session);
    if (!token) {
      return NextResponse.json(
        { error: "Failed to initialize session." },
        { status: 500 }
      );
    }

    const res = NextResponse.json({
      ok: true,
      role: session.role,
      actorName: session.actorName,
    });
    res.cookies.set(ADMIN_COOKIE_NAME, token, ADMIN_COOKIE_OPTIONS);
    return res;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE_NAME, "", {
    ...ADMIN_COOKIE_OPTIONS,
    maxAge: 0,
  });
  return res;
}
