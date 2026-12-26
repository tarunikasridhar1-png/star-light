// Verification test spec for Star Light Firestore security rules ("Dirty Dozen")
export const DIRTY_DOZEN_SPECS = [
  { name: '1. Unauthenticated PII read on /users/{uid}', expected: 'PERMISSION_DENIED' },
  { name: '2. Cross-user PII read on /users/{otherUid}', expected: 'PERMISSION_DENIED' },
  { name: '3. Unverified email user video creation', expected: 'PERMISSION_DENIED' },
  { name: '4. Shadow field injection (isVerified: true) on /videos/{id}', expected: 'PERMISSION_DENIED' },
  { name: '5. Identity spoofing (authorId != auth.uid) on /videos/{id}', expected: 'PERMISSION_DENIED' },
  { name: '6. Client-supplied timestamp tampering on /videos/{id}', expected: 'PERMISSION_DENIED' },
  { name: '7. ID poisoning (>128 chars or special chars) on /videos/{id}', expected: 'PERMISSION_DENIED' },
  { name: '8. Author immutability bypass on /videos/{id} update', expected: 'PERMISSION_DENIED' },
  { name: '9. Orphaned comment write on missing parent video', expected: 'PERMISSION_DENIED' },
  { name: '10. Like spoofing on /videos/{id}/likes/{victimUid}', expected: 'PERMISSION_DENIED' },
  { name: '11. Reopening an ended live stream (status: ended -> live)', expected: 'PERMISSION_DENIED' },
  { name: '12. Oversized comment text (>500 chars) denial-of-wallet guard', expected: 'PERMISSION_DENIED' },
] as const;
