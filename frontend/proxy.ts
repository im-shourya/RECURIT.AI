import { NextResponse, type NextRequest } from 'next/server'

// The session cookie is scoped to /api, so this checks the presence hint the
// API sets beside it. It only spares signed-out visitors the dashboard shell;
// the API still authorises every request.
export function proxy(request: NextRequest) {
  if (request.cookies.has('recruit_signed_in')) return NextResponse.next()
  return NextResponse.redirect(new URL('/auth/login', request.url))
}

export const config = { matcher: ['/dashboard/:path*'] }
