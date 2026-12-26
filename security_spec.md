# Star Light Security Specification

## 1. Data Invariants
1. Private PII (`email`, `uid`) in `/users/{userId}` is readable and writable exclusively by the authenticated owner (`request.auth.uid == userId`) with `email_verified == true`.
2. Public creator profiles in `/creators/{userId}` contain zero PII and can only be created/updated by the matching authenticated user.
3. Video posts in `/videos/{videoId}` enforce strict `authorId == request.auth.uid` on creation, immutable `authorId` and `createdAt`, server timestamp validation (`request.time`), and non-author updates are restricted strictly to `likesCount`, `commentsCount`, or `viewsCount` (bounded +/- 1 delta) or author-only edits.
4. Subcollection writes (`/videos/{videoId}/comments/{commentId}`, `/videos/{videoId}/likes/{userId}`, `/liveStreams/{streamId}/messages/{messageId}`) enforce Master Gate `exists(...)` on the parent document and `authorId`/`userId`/`senderId == request.auth.uid`.
5. Live stream terminal state locking: once a live stream reaches `status == 'ended'`, non-admin clients cannot reopen or modify it.
6. All document IDs are validated with `isValidId()` (`^[a-zA-Z0-9_-]+$`, `<= 128` chars) and every string/list field has explicit `.size()` boundaries.

## 2. Dirty Dozen Payloads (Must All Be Rejected)
1. Unauthenticated read of `/users/user_1` (PII leak).
2. Authenticated non-owner `get` of `/users/other_uid` (cross-user PII read).
3. Unverified email user creating `/videos/vid_1` (`email_verified == false`).
4. Shadow field injection on `/videos/vid_1` (`{ ..., isVerified: true }` ghost field).
5. Identity spoofing on `/videos/vid_1` (`authorId: "someone_else"`).
6. Timestamp tampering on `/videos/vid_1` (`createdAt` set to past/future client timestamp instead of `request.time`).
7. ID poisoning on `/videos/` (`id` > 128 chars or containing `../$`).
8. Author immutability bypass on `/videos/vid_1` update (`authorId` mutated).
9. Orphaned comment write on `/videos/nonexistent/comments/c1` (missing parent video).
10. Like spoofing on `/videos/vid_1/likes/victim_uid` by `attacker_uid`.
11. Reopening an ended live stream (`status: "ended"` -> `status: "live"`).
12. Oversized payload attack (`text` > 500 chars on comment, or `title` > 140 chars on video).
