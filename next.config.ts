import type { NextConfig } from "next";

// Python sources the import workers run. The interpreter and its dependencies
// are provisioned separately (see scripts/documents/README.md).
const importWorkerSources = [
  "./scripts/documents/**/*.py",
  "./scripts/ingestion/**/*.py",
  "./scripts/scraper/**/*.py",
  "./scripts/intelligence/**/*.py",
  "./scripts/intelligence/data/*.csv",
  "./scripts/intelligence/taxonomy.json",
  "./scripts/models.py",
];

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/intelligence/upload": importWorkerSources,
    "/intelligence/import-url": importWorkerSources,
  },
  compiler: {
    styledComponents: true,
  },
};

export default nextConfig;
