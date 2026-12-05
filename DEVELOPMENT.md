# Riding a Tangent — development checkpoint v0.18-dev

Baseline: main commit fb283e59aa1e36758e5a2111846ff89e23048c64 (v0.15). Preserved in baseline-v0.15-2026-12-05.

## Included
- Existing centered road renderer and graph retained.
- New elevated right-rear oblique renderer and graph-only selection. The oblique renderer uses a simplified orthographic projection and car model; it is not a visual match for the textured legacy renderer yet.
- World-coordinate live and frozen tangents, automatic equal-horizontal-increment samples, spacing, length, retention and clear controls.
- Seven curated guided tours with exact stop positions, local exploration and previous/next navigation; one-sided directions drawn in the graph at known singularities.
- Optional spatially aligned first/second derivative traces revealed over visited intervals.
- Preliminary time/position/slope recording with discontinuity markers; legacy horizontal motion remains unchanged.

## Validation
Syntax compiled for all scripts. Numerical tangent sampling and segment length checked; simulated DOM/canvas integration exercised camera changes, automatic/manual tangents, clearing, derivative toggle and all stops in seven tours. These are not real browser/visual/performance tests. Actual browser access to the repository was unavailable from the development environment.

## Release gate
Review the 3/4 camera appearance, scale, right-shoulder orientation, readability of tangent trail, and layout on desktop/mobile. Camera switching is immediate; animation is deferred. The original centered road view is a legacy chase view, not a true cockpit camera. Preserve live version until visual and interaction tests are performed. Do not label numerically computed derivatives as exact except where the curated tour provides exact facts.

## Next
1. Resolve camera framing and actual browser validation; refine one-sided tangent rendering in spatial views.
2. Add secant/difference quotient and frozen tangent approximation tools.
3. Replace the legacy horizontal cruise model with an optional tangential acceleration model (signed arc-length coordinate, time stepping, explicit nonphysical discontinuity transitions). Preserve legacy mode.
4. Add time graphs, velocity vectors and components, programmable speed/acceleration functions, chain/product rule experiments.
