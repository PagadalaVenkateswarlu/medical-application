import { useEffect, useRef, useState } from 'react'
import {
  deleteUser,
  linkWithPhoneNumber,
  RecaptchaVerifier,
  reload,
  signInWithPhoneNumber,
  signOut,
} from '@firebase/auth'
import { getIdentityPlatformErrorMessage, identityPlatformAuth } from './lib/identityPlatform'
import './PhoneVerification.css'

function phoneErrorMessage(error) {
  const code = typeof error?.code === 'string' ? error.code : ''
  if (code === 'auth/credential-already-in-use' || code === 'auth/phone-number-already-exists') {
    return 'That phone number is already linked to another account. Sign in to the account that owns it or use a different number.'
  }
  if (code === 'auth/invalid-verification-code') {
    return 'That verification code is incorrect. Check the latest SMS and try again.'
  }
  if (code === 'auth/code-expired' || code === 'auth/session-expired') {
    return 'That verification code has expired. Request a new code and try again.'
  }
  if (code === 'auth/requires-recent-login') {
    return 'For your security, sign out and sign back in before linking a phone number.'
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Phone sign-in is not enabled for this Identity Platform project. Ask its administrator to enable the phone provider.'
  }
  if (code === 'auth/invalid-phone-number') {
    return 'Enter a valid phone number in international format, for example +919876543210.'
  }
  return getIdentityPlatformErrorMessage(error)
}

export default function PhoneVerification({ user, onClose }) {
  const captchaContainer = useRef(null)
  const verifier = useRef(null)
  const onCloseRef = useRef(onClose)
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '')
  const [verificationCode, setVerificationCode] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  const [verifiedPhone, setVerifiedPhone] = useState(user?.phoneNumber || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    function closeOnEscape(event) {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('keydown', closeOnEscape)
      verifier.current?.clear()
      verifier.current = null
    }
  }, [])

  async function sendCode(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!user || !identityPlatformAuth || user.uid !== identityPlatformAuth.currentUser?.uid) {
      setError('Your sign-in session is no longer active. Sign in again before linking a phone.')
      return
    }
    const normalizedPhone = phoneNumber.trim()
    if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
      setError('Enter a valid phone number in international format, for example +919876543210.')
      return
    }

    setBusy(true)
    try {
      verifier.current?.clear()
      verifier.current = new RecaptchaVerifier(identityPlatformAuth, captchaContainer.current, {
        size: 'normal',
      })
      const result = await linkWithPhoneNumber(user, normalizedPhone, verifier.current)
      setConfirmation(result)
      setPhoneNumber(normalizedPhone)
      setMessage(`A verification code was sent to ${normalizedPhone}.`)
    } catch (sendError) {
      verifier.current?.clear()
      verifier.current = null
      setError(phoneErrorMessage(sendError))
    } finally {
      setBusy(false)
    }
  }

  async function verifyCode(event) {
    event.preventDefault()
    if (!confirmation) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const credential = await confirmation.confirm(verificationCode.trim())
      await reload(credential.user)
      await credential.user.getIdToken(true)
      setVerifiedPhone(credential.user.phoneNumber || phoneNumber)
      setConfirmation(null)
      setMessage('Phone number verified and linked to this account.')
      verifier.current?.clear()
      verifier.current = null
    } catch (verifyError) {
      setError(phoneErrorMessage(verifyError))
    } finally {
      setBusy(false)
    }
  }

  return <div className="phone-verification-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose()
  }}>
    <section className="phone-verification-dialog" role="dialog" aria-modal="true" aria-labelledby="phone-verification-title">
      <button className="phone-verification-close" type="button" onClick={onClose} aria-label="Close phone verification">×</button>
      <p className="phone-verification-eyebrow">ACCOUNT SECURITY</p>
      <h2 id="phone-verification-title">Phone verification</h2>
      <p className="phone-verification-description">Link a phone number with a one-time code. Your current email sign-in and account permissions remain unchanged.</p>
      {verifiedPhone ? <p className="phone-verification-status" role="status">Verified phone: <strong>{verifiedPhone}</strong></p> : <form onSubmit={confirmation ? verifyCode : sendCode}>
        <label htmlFor="phone-verification-number">Phone number</label>
        <input
          id="phone-verification-number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+919876543210"
          value={phoneNumber}
          onChange={(event) => setPhoneNumber(event.target.value)}
          disabled={busy || Boolean(confirmation)}
          required
        />
        {confirmation && <>
          <label htmlFor="phone-verification-code">One-time code</label>
          <input
            id="phone-verification-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={verificationCode}
            onChange={(event) => setVerificationCode(event.target.value)}
            disabled={busy}
            required
          />
        </>}
        <div ref={captchaContainer} className="phone-verification-captcha" />
        {error && <p className="phone-verification-error" role="alert">{error}</p>}
        {message && <p className="phone-verification-message" role="status">{message}</p>}
        <button className="phone-verification-submit" type="submit" disabled={busy || (confirmation && !verificationCode.trim())}>
          {busy ? 'Please wait…' : confirmation ? 'Verify and link phone' : 'Send verification code'}
        </button>
        {confirmation && <button className="phone-verification-resend" type="button" onClick={() => {
          setConfirmation(null)
          setVerificationCode('')
          setMessage('')
          setError('')
        }} disabled={busy}>Use another number</button>}
      </form>}
      {verifiedPhone && message && <p className="phone-verification-message" role="status">{message}</p>}
      <p className="phone-verification-note">SMS verification is subject to Identity Platform provider settings, country policy, and quotas. Your phone number is managed by the identity provider and is not added to store or order records by this step.</p>
    </section>
  </div>
}

export function PhoneOtpSignIn({ onAuthAttempt = () => {}, onClose, onSuccess }) {
  const captchaContainer = useRef(null)
  const verifier = useRef(null)
  const onCloseRef = useRef(onClose)
  const [phoneNumber, setPhoneNumber] = useState('')
  const [verificationCode, setVerificationCode] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    function closeOnEscape(event) {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('keydown', closeOnEscape)
      verifier.current?.clear()
      verifier.current = null
    }
  }, [])

  async function sendCode(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    const normalizedPhone = phoneNumber.trim()
    if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
      setError('Enter a valid phone number in international format, for example +919876543210.')
      return
    }

    setBusy(true)
    try {
      verifier.current?.clear()
      verifier.current = new RecaptchaVerifier(identityPlatformAuth, captchaContainer.current, {
        size: 'normal',
      })
      const result = await signInWithPhoneNumber(identityPlatformAuth, normalizedPhone, verifier.current)
      setConfirmation(result)
      setPhoneNumber(normalizedPhone)
      setMessage(`A verification code was sent to ${normalizedPhone}.`)
    } catch (sendError) {
      verifier.current?.clear()
      verifier.current = null
      setError(phoneErrorMessage(sendError))
    } finally {
      setBusy(false)
    }
  }

  async function verifyCode(event) {
    event.preventDefault()
    if (!confirmation) return
    setBusy(true)
    setError('')
    setMessage('')
    onAuthAttempt(true)
    try {
      const credential = await confirmation.confirm(verificationCode.trim())
      const signedInUser = credential.user
      if (signedInUser.emailVerified && signedInUser.email) {
        await signedInUser.getIdToken(true)
        onAuthAttempt(false)
        onSuccess()
        onClose()
        return
      }

      if (!signedInUser.email) {
        try {
          await deleteUser(signedInUser)
          setError('This phone is not linked to an existing account. Sign in with your verified email first, then link the phone from your profile.')
        } catch (deleteError) {
          let cleanupError = ''
          try {
            await signOut(identityPlatformAuth)
          } catch (signOutError) {
            cleanupError = ` Sign-out also failed: ${phoneErrorMessage(signOutError)}`
          }
          setError(`This phone is not linked to an existing account, and its temporary phone-only account could not be removed: ${phoneErrorMessage(deleteError)}.${cleanupError}`)
        }
      } else {
        try {
          await signOut(identityPlatformAuth)
          setError('This account still needs a verified email address. Sign in with email and complete verification before using phone OTP.')
        } catch (signOutError) {
          setError(`This account needs a verified email address, but sign-out failed: ${phoneErrorMessage(signOutError)}`)
        }
      }
      setConfirmation(null)
      setVerificationCode('')
      setMessage('')
      verifier.current?.clear()
      verifier.current = null
    } catch (verifyError) {
      setError(phoneErrorMessage(verifyError))
    } finally {
      onAuthAttempt(false)
      setBusy(false)
    }
  }

  return <div className="phone-verification-backdrop" onMouseDown={(event) => {
    if (!busy && event.target === event.currentTarget) onClose()
  }}>
    <section className="phone-verification-dialog" role="dialog" aria-modal="true" aria-labelledby="phone-otp-signin-title">
      <button className="phone-verification-close" type="button" onClick={onClose} aria-label="Close phone sign-in" disabled={busy}>×</button>
      <p className="phone-verification-eyebrow">SECURE SIGN IN</p>
      <h2 id="phone-otp-signin-title">Sign in with phone OTP</h2>
      <p className="phone-verification-description">Use a phone number already linked to an existing account with a verified email. Phone-only accounts are not accepted.</p>
      <form onSubmit={confirmation ? verifyCode : sendCode}>
        <label htmlFor="phone-otp-signin-number">Phone number</label>
        <input
          id="phone-otp-signin-number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+919876543210"
          value={phoneNumber}
          onChange={(event) => setPhoneNumber(event.target.value)}
          disabled={busy || Boolean(confirmation)}
          required
        />
        {confirmation && <>
          <label htmlFor="phone-otp-signin-code">One-time code</label>
          <input
            id="phone-otp-signin-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={verificationCode}
            onChange={(event) => setVerificationCode(event.target.value)}
            disabled={busy}
            required
          />
        </>}
        <div ref={captchaContainer} className="phone-verification-captcha" />
        {error && <p className="phone-verification-error" role="alert">{error}</p>}
        {message && <p className="phone-verification-message" role="status">{message}</p>}
        <button className="phone-verification-submit" type="submit" disabled={busy || (confirmation && !verificationCode.trim())}>
          {busy ? 'Please wait…' : confirmation ? 'Verify and sign in' : 'Send verification code'}
        </button>
        {confirmation && <button className="phone-verification-resend" type="button" onClick={() => {
          setConfirmation(null)
          setVerificationCode('')
          setMessage('')
          setError('')
        }} disabled={busy}>Use another number</button>}
      </form>
      <p className="phone-verification-note">SMS is controlled by Identity Platform's country policy and quotas. If this account has not linked a phone yet, sign in with email and link it first.</p>
    </section>
  </div>
}
