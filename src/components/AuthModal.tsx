import React, { useState } from 'react';
import { signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { LogOut, X } from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';

interface AuthModalProps {
  open: boolean;
  user: User | null;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, user, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleGoogleSignIn() {
    setLoading(true);
    setError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const u = cred.user;
      const safeHandle = (u.displayName || u.email?.split('@')[0] || 'creator')
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .slice(0, 32) || 'creator';

      const userRef = doc(db, 'users', u.uid);
      const creatorRef = doc(db, 'creators', u.uid);
      try {
        const existingUser = await getDoc(userRef);
        if (!existingUser.exists()) {
          await setDoc(userRef, {
            uid: u.uid,
            displayName: (u.displayName || 'Star Light Creator').slice(0, 80),
            email: (u.email || 'unknown@starlight.app').slice(0, 150),
            handle: safeHandle,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        const existingCreator = await getDoc(creatorRef);
        if (!existingCreator.exists()) {
          await setDoc(creatorRef, {
            uid: u.uid,
            displayName: (u.displayName || 'Star Light Creator').slice(0, 80),
            handle: safeHandle,
            bio: 'Creator on Star Light',
            followerCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, `users/${u.uid}`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete Google sign-in.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSignOut() {
    setLoading(true);
    try {
      await signOut(auth);
      onClose();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">
            {user ? 'Creator Account' : 'Sign in to Star Light'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {user ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#181B22] border border-white/8 space-y-1">
              <p className="text-sm font-medium text-white">{user.displayName || 'Creator'}</p>
              <p className="text-xs text-zinc-400">{user.email}</p>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Your published videos, likes, comments, generated music tracks, and live broadcasts are synced with your Star Light creator profile.
            </p>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={loading}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white/8 hover:bg-white/12 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>{loading ? 'Signing out...' : 'Sign out'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-zinc-300 leading-relaxed">
              Sign in with Google to publish videos, save Lyria soundtracks, comment, like, and host real-time live streams.
            </p>
            {error && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                {error}
              </div>
            )}
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {loading ? 'Connecting...' : 'Continue with Google'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
