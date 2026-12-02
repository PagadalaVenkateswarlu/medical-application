import { getApp, getApps, initializeApp } from '@firebase/app'
import { getAuth } from '@firebase/auth'

const identityPlatformConfig = {
  apiKey: import.meta.env.VITE_IDENTITY_PLATFORM_API_KEY || import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_IDENTITY_PLATFORM_AUTH_DOMAIN || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_IDENTITY_PLATFORM_PROJECT_ID || import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_IDENTITY_PLATFORM_APP_ID || import.meta.env.VITE_FIREBASE_APP_ID,
}

export const isIdentityPlatformConfigured = Object.values(identityPlatformConfig).every(Boolean)

const identityPlatformApp = isIdentityPlatformConfigured
  ? getApps().length ? getApp() : initializeApp(identityPlatformConfig)
  : null

export const identityPlatformAuth = identityPlatformApp ? getAuth(identityPlatformApp) : null

export function getIdentityPlatformErrorMessage(error) {
  const code = typeof error?.code === 'string' ? error.code : ''
  if (code === 'auth/multi-factor-auth-required') {
    return 'This account or Identity Platform project still requires a second factor. To use email and password only, a project administrator must disable MFA enforcement and remove any enrolled second factors for this account.'
  }
  if (code === 'auth/email-already-in-use') {
    return 'This email already has an account. Sign in with it, or reset its password if you cannot remember it.'
  }
  if (code === 'auth/invalid-credential') {
    return 'Email or password is incorrect, or this account belongs to a different Google Cloud project. Check your credentials, use “Forgot password?” if needed, and confirm the app is configured for the project where your account was created.'
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many sign-in attempts. Google Identity Platform has temporarily blocked requests. Wait before trying again.'
  }
  if (code === 'auth/invalid-api-key') {
    return 'Google Identity Platform rejected the web API key. Check that the frontend uses the correct project’s API key and that its API/referrer restrictions allow this site.'
  }
  if (code === 'auth/app-not-authorized' || code === 'auth/unauthorized-domain') {
    return 'This website is not authorized for the configured Identity Platform project. Add the current hostname to its authorized domains and check the web API key’s website restrictions.'
  }
  if (code === 'auth/network-request-failed') {
    return 'Could not reach Google Identity Platform. Check your internet connection, browser network restrictions, and try again.'
  }

  const message = error instanceof Error ? error.message : ''
  const cleanMessage = message
    .replace(/^Firebase:\s*/i, '')
    .replace(/\s*\(auth\/[^)]+\)\.?$/, '')
    .trim()
  if (cleanMessage && !/^(error|unknown error|internal error)\.?$/i.test(cleanMessage)) {
    return cleanMessage
  }
  return code
    ? `Google Identity Platform could not complete authentication (reference: ${code}). Check the project configuration and try again.`
    : 'Google Identity Platform could not complete authentication. Check the project configuration and try again.'
}
