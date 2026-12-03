/**
 * Experiment 3 (Feature-Flagged): Zhihu Hackathon OAuth + Favorites Stale-Guide Audit.
 * Per `hackathon-oauth.md`, Hackathon App ID / App Key are issued after project creation
 * opens on 2026-12-05 10:00. Keep strictly isolated behind env flag so zero-login flow
 * never breaks if credentials are not yet provisioned.
 */
export function isZhihuOAuthEnabled(): boolean {
  return (
    process.env.NEXT_PUBLIC_ENABLE_ZHIHU_OAUTH === "true" &&
    Boolean((process.env.ZHIHU_OAUTH_APP_ID || "").trim()) &&
    Boolean((process.env.ZHIHU_OAUTH_APP_KEY || "").trim()) &&
    Boolean((process.env.ZHIHU_OAUTH_REDIRECT_URI || "").trim())
  );
}

export function getZhihuOAuthConfig() {
  return {
    appId: (process.env.ZHIHU_OAUTH_APP_ID || "").trim(),
    redirectUri: (process.env.ZHIHU_OAUTH_REDIRECT_URI || "").trim(),
    userInfoEndpoint: "https://openapi.zhihu.com/user",
    favoritesEndpoint: "https://developer.zhihu.com/api/v1/user/favorites",
  };
}
