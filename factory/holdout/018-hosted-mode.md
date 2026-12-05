# Holdout 018-hosted-mode

1. **Given** a shared secret is configured and a request sends a secret of a different length than the real one (or an empty header value), **when** the secret is compared, **then** the request is answered 401 without throwing an exception (the constant-time comparison must handle unequal lengths).

2. **Given** a finished job and a file request with a `Range` header that is open-ended (`bytes=100-`), a suffix (`bytes=-500`), or starts beyond the file size, **when** the file route answers, **then** the first two return 206 with correct `Content-Range` and `Content-Length`, and the last returns 416, never a crash or the full file with 200.

3. **Given** a file name that matches the allowed pattern but belongs to another job (for example `other-job-s1.mp4` requested under job `abc`) or a name containing `..`, an encoded slash, or an uppercase letter, **when** it is requested, **then** the answer is 404 and nothing outside `public/videos` is read.
