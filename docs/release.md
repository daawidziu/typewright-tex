# Release

Two things go online, each on its own: TeX Live in [the store](store.md), and `@typewright/tex` as a GitHub release.

Release the store first if you have a new TeX Live release. `@typewright/tex` contains its checksums, so it needs a new version after that.

## Set up the store

Do this once. The store is a Cloudflare R2 bucket behind the domain `packages.typewright.sh`, so `typewright.sh` must be in the same Cloudflare account. Each TeX Live release needs about 1.1 GB. R2 stores 10 GB for free and doesn't charge for downloads.

1. Create an R2 bucket with the name `typewright-packages`.
2. In the settings of the bucket, connect the custom domain `packages.typewright.sh`. Leave the public address `r2.dev` off.
3. Add a cache rule for the host `packages.typewright.sh`. By default, Cloudflare doesn't cache files without an extension, and almost all files in the store have none. Use these settings:
   - Cache eligibility: eligible for cache
   - Edge TTL: ignore the cache-control header and use one year
   - Browser TTL: override the origin and use one year
   - Status code TTL: "No store" for 400 and above, so that Cloudflare doesn't remember a missing file
4. Add a response header transform rule for the same host. It sets `Access-Control-Allow-Origin` to `*`, because Typewright is at another address and browsers require this header.
5. Create an R2 API token with the permission Object Read & Write, only for this bucket.

## Upload a TeX Live release

**You can't change a release after the upload.** Before you upload, run `bun run compare` and make sure that it reports `same` for every document.

1. Set the address of the bucket and the key:

   ```bash
   export S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   export S3_BUCKET=typewright-packages
   export S3_ACCESS_KEY_ID=…
   export S3_SECRET_ACCESS_KEY=…
   ```

2. See which files are missing in the bucket:

   ```bash
   bun run upload:store
   ```

3. Upload them. If the upload stops in the middle, run it again:

   ```bash
   bun run upload:store --yes
   ```

4. Check that a web page can use the store:

   ```bash
   bun run check:store https://packages.typewright.sh
   ```

The upload only adds files, and it adds the release file last. If a file in the bucket has a different size than yours, the upload stops. It doesn't compare the content.

## Release the package

1. Set the new version in `package.json`, and commit it. Before `1.0.0`, raise the second number if the API changes or gets a new feature, and the third number for a fix.
2. Push a tag with the same version, such as `v0.1.0`.

GitHub then checks the code, builds `typewright-tex.tgz`, and adds it to a new GitHub release. To install it from there, add this to the `dependencies` of a project:

```json
"@typewright/tex": "https://github.com/daawidziu/typewright-tex/releases/download/v0.1.0/typewright-tex.tgz"
```

To build the same file on your computer, run `bun run build:package`. It writes `.work/typewright-tex.tgz` and needs neither the engine nor the store.
