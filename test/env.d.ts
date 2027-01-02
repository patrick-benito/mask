declare namespace Cloudflare {
  interface Env {
    TEST_MIGRATIONS: D1Migration[];
  }
}

interface D1Migration {
  name: string;
  queries: string[];
}
