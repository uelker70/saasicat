// The second factor as an authenticator shows it, for a test that runs the
// platform's own check of it: a secret as it is enrolled, and the code it gives
// now.

import { generate, generateSecret } from 'otplib';

export const anEnrolledSecret = () => generateSecret();

/** The code an authenticator shows for `secret` now. */
export const codeFor = (secret) => generate({ secret });
