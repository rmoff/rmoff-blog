#!/bin/bash
# Build reveal.js presentations into static/, which Hugo publishes as is, next to the talk's page.
# Run by hand after editing a slides.adoc, and commit the result. Hugo won't build with an .html file in content/.
find content/talk -name "slides.adoc" -type f | while read -r file; do
    dir=$(dirname "$file")
    out="static/${dir#content/}"
    echo "Building $file into $out"
    asciidoctor-revealjs "$file" -D "$out"
done
