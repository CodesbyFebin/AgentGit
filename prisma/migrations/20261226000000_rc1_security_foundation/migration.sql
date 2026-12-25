-- RC1 security foundation: bind every review to the source commit it was given on.
ALTER TABLE "PullRequestReview" ADD COLUMN "headSha" TEXT NOT NULL DEFAULT '';
