import crypto from "crypto";
import http from "http";
import { shell } from "electron";
import { qrDataURL } from "./provider";

export interface OAuthResult {
  code: string;
  redirectUri: string;
  verifier: string;
}

export class LoopbackOAuth {
  private result: OAuthResult | undefined;
  private error: string | undefined;
  private server: http.Server | undefined;
  private state = "";
  private verifier = "";

  async start(
    authorizeUrl: (redirectUri: string, state: string, challenge: string) => string,
  ): Promise<string> {
    this.close();
    this.result = undefined;
    this.error = undefined;
    this.state = crypto.randomUUID();
    this.verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto
      .createHash("sha256")
      .update(this.verifier)
      .digest("base64url");

    const redirectUri = await new Promise<string>((resolve, reject) => {
      const server = http.createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(
          "<!doctype html><meta charset=utf-8><h2>登录已处理</h2><p>可以返回 Melody。</p>",
        );
        if (url.searchParams.get("state") !== this.state) {
          this.error = "OAuth 状态校验失败，请重新登录";
        } else if (url.searchParams.has("error")) {
          this.error =
            url.searchParams.get("error_description") ??
            url.searchParams.get("error") ??
            "登录已取消";
        } else {
          const code = url.searchParams.get("code");
          if (code)
            this.result = {
              code,
              redirectUri: resolveRedirectUri(server),
              verifier: this.verifier,
            };
          else this.error = "登录回调缺少授权码";
        }
        this.close();
      });
      server.on("error", reject);
      const configuredPort = Number(process.env.MELODY_OAUTH_PORT ?? 8765);
      if (!Number.isInteger(configuredPort) || configuredPort < 1024 || configuredPort > 65535)
        throw new Error("MELODY_OAUTH_PORT 必须是 1024 到 65535 之间的整数");
      server.listen(configuredPort, "127.0.0.1", () => {
        this.server = server;
        resolve(resolveRedirectUri(server));
      });
    });

    const url = authorizeUrl(redirectUri, this.state, challenge);
    await shell.openExternal(url);
    return qrDataURL(url);
  }

  poll():
    | { state: "waiting" }
    | { state: "success"; value: OAuthResult }
    | { state: "error"; message: string } {
    if (this.error) return { state: "error", message: this.error };
    if (this.result) {
      const value = this.result;
      this.result = undefined;
      return { state: "success", value };
    }
    return { state: "waiting" };
  }

  close(): void {
    this.server?.close();
    this.server = undefined;
  }
}

function resolveRedirectUri(server: http.Server): string {
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("OAuth 回调端口创建失败");
  return `http://127.0.0.1:${address.port}/callback`;
}
