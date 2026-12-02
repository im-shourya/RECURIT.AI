import { NextResponse, type NextRequest } from 'next/server'

// Keeps the dashboard shell away from visitors with no session at all. Only
// checks the cookie is present; the API still verifies it on every call.
export function middleware(request: NextRequest) {
  if (request.cookies.has('recruit_session')) return NextResponse.next()
  return NextResponse.redirect(new URL('/auth/login', request.url))
}

export const config = { matcher: ['/dashboard/:path*'] }
