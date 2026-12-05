import { NextResponse, type NextRequest } from "next/server";
import { isLocalRequest } from "./lib/localhost";

export function proxy(req: NextRequest) {
  if (!isLocalRequest(req.headers)) {
    return new NextResponse("clauditor studio only accepts requests from this computer (localhost).", { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
