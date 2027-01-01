/** This site's address, which push services want so they can reach whoever runs it. They refuse localhost. */
export const siteOf = (req: Request) => `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || req.headers.get("host") || "localhost"}`;
