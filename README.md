# Unofficial SPAR Job Portal

An unofficial portal for browsing SPAR Austria job listings on a map.

![Desktop view of the SPAR job portal with search filters, job listings, and locations on a map of Austria](docs/screenshot.png)

## Quick start

**Run the frontend.** From `frontend/`:

```sh
npm run dev
```

Open <http://127.0.0.1:8000/>. No build or npm install is needed.

**Work with job data.** From the repository root, choose the [uv](https://docs.astral.sh/uv/) command for what you want to do:

- **Fetch the latest listings:** `uv run update-spar-jobs update -v`
- **Look up missing location details for the current listings:** `uv run update-spar-jobs maintain -v`
- **Apply local corrections without network requests:** `uv run update-spar-jobs rebuild -v`

## Disclaimer

This is an independent project and is not affiliated with, endorsed by, or connected to SPAR Österreich.

## License

The project's original code is licensed under the [MIT License](LICENSE). The MIT license does not grant rights to SPAR’s trademarks or job listings. Bundled [libraries](frontend/vendor/) and [fonts](frontend/fonts/) retain their own licenses.
