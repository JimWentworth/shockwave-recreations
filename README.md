# Classic Shockwave Archive — HTML5 Recreations

Faithful, self-contained HTML5 recreations of four classic **Macromedia Director Shockwave (`.dcr`)** interactive multimedia works, with original bitmaps, pre-rendered `RTE2` typography, Score choreography, Lingo behaviors, transitions, and Web Audio soundtracks preserved.

## Included Works

| Movie | Original Format | Highlights | Launch Path |
| --- | --- | --- | --- |
| **Colorado: Then and Now — Earth Into Artifact** | Director 6 (`colorado.dcr`) | All 14 historic & 1996 photographs across 7 Colorado locations, relief map hover hotspots, sliding *The Past* / *Then and Now* menus, Pixel Dissolve transitions, *Earth Into Artifact* essay, and original typewriter/whoosh SFX. | [`colorado-movie/`](./colorado-movie/) |
| **History of Color in Art** | Director 6 (`historymovie.dcr`) | 74 original art masterpieces & historical pigment palettes from 15,000 BC Lascaux cave paintings to 1925 AD Miró across 40 eras, with on-stage hover-preview timeline dates and 152 pre-rendered typography blocks. | [`history-movie/`](./history-movie/) |
| **SLR — Mastering the Light** | Director 8 (`SLR.dcr`) | Interactive 35mm photography primer with 5 real-time optical SLR viewfinder simulations (aperture/DOF bokeh, shutter speed motion blur, exposure meter, focal length, and metering modes) plus shutter & intro audio. | [`slr-movie/`](./slr-movie/) |
| **Shape Movie** | Director 6 (`Shape_Movie.dcr`) | Interactive visual-design exploration of figure-ground, geometric & organic form, and composition across 280+ original bitmaps/rich-text assets with Web Audio soundtrack (*Coltrane*, *Flute*, *Eastern*). | [`shape-movie/`](./shape-movie/) |

## Running Locally

Because the engines load JSON scores and audio via `fetch()`, serve the repository root over any local static HTTP server:

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000/](http://localhost:8000/).

## Hosting on GitHub Pages

All paths are strictly relative with zero build step required:

1. Push this repository to GitHub (e.g., via **GitHub Desktop**).
2. In your repository on GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**.
4. Your interactive archive will be live at `https://<username>.github.io/<repo-name>/`.
