---
"@pitter-patter/shuffle": patch
---

Position the default drag handle element with a `bottom` offset instead of
`transform: translateY(-100%)`, as the latter could leave a 1-pixel dead zone below the handle in
Firefox due to subpixel rounding when rendering elements with a `transform`
