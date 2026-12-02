import { RequestHandler } from "express";

type TurnstileConfig = {enabled: false} | {enabled: true; siteKey: string; secretKey: string; hostnames: string[]};

export function loginChallengeConfig(env: NodeJS.ProcessEnv = process.env): TurnstileConfig {
	const enabled = env.TURNSTILE_ENABLED;
	if (enabled === undefined || enabled === "0") {
		if (enabled === undefined && (env.TURNSTILE_SITE_KEY || env.TURNSTILE_SECRET_KEY)) {
			throw new Error("Set TURNSTILE_ENABLED explicitly when configuring Turnstile");
		}
		return {enabled: false};
	}
	if (enabled !== "1") throw new Error("TURNSTILE_ENABLED must be 0 or 1");
	const siteKey = env.TURNSTILE_SITE_KEY?.trim();
	const secretKey = env.TURNSTILE_SECRET_KEY?.trim();
	const hostnames = (env.TURNSTILE_HOSTNAMES || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
	if (!siteKey || !secretKey || !hostnames.length || hostnames.some(host => !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(host))) {
		throw new Error("Turnstile requires both keys and exact hostnames (no scheme, port or path)");
	}
	// Dummy keys do not verify hostname/action and must never enable real authentication.
	if (/^[123]x0+/.test(siteKey) || /^[123]x0+/.test(secretKey)) throw new Error("Turnstile dummy keys are not allowed on the authentication server");
	return {enabled: true, siteKey, secretKey, hostnames};
}

export function loginChallengeProtection(settings: TurnstileConfig, request: typeof fetch = fetch): {
	configuration: RequestHandler;
	verify: RequestHandler;
} {
	const configuration: RequestHandler = (_req, res) => {
		res.setHeader("Cache-Control", "private, no-store");
		res.json(settings.enabled ? {enabled: true, siteKey: settings.siteKey} : {enabled: false});
	};
	const verify: RequestHandler = async (req, res, next) => {
		if (!settings.enabled) {
			next();
			return;
		}
		res.setHeader("Cache-Control", "private, no-store");
		const token = req.body?.turnstileToken;
		if (typeof token !== "string" || !token.trim() || token.length > 2048) {
			res.status(400).json({code: "LOGIN_CHALLENGE_REQUIRED"});
			return;
		}
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 5_000);
		try {
			// Do not forward credentials, request headers or untrusted client IP headers.
			const result = await request("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
				method: "POST", redirect: "error", signal: controller.signal,
				headers: new Headers([["Content-Type", "application/json"]]),
				body: JSON.stringify({secret: settings.secretKey, response: token})
			});
			if (!result.ok) throw new Error("Siteverify unavailable");
			const validation = await result.json() as {success?: boolean; hostname?: string; action?: string} & Record<string, unknown>;
			if (!validation || typeof validation.success !== "boolean") throw new Error("Invalid Siteverify response");
			const codes = Array.isArray(validation["error-codes"]) ? validation["error-codes"] : [];
			if (codes.some(code => ["internal-error", "missing-input-secret", "invalid-input-secret"].includes(code))) {
				throw new Error("Siteverify configuration or service unavailable");
			}
			if (validation.success !== true || validation.action !== "login" || !settings.hostnames.includes(validation.hostname)) {
				res.status(403).json({code: "LOGIN_CHALLENGE_INVALID"});
				return;
			}
		} catch {
			// Never log the secret, response token or upstream request/exception object.
			res.status(503).json({code: "LOGIN_CHALLENGE_UNAVAILABLE"});
			return;
		} finally {
			clearTimeout(timer);
		}
		next();
	};
	return {configuration, verify};
}
