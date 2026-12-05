# Holdout scenarios 000-smoke

1. Given the production build is started and /health is requested twice several seconds apart, When both responses are compared, Then the displayed build time is identical (it is not the current request time).
2. Given the built app is running, When /health is requested, Then the HTTP status is 200 and the visible text `ok` appears on its own, in lowercase, not as part of an error message such as "not ok".
3. Given the /health page output, When the displayed time is parsed, Then it is a valid date that is not in the future and not earlier than the start of the build process.
4. Given the home page `/`, When it is requested after adding /health, Then it still returns 200 and still shows the app name.
