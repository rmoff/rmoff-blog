FROM ghcr.io/gohugoio/hugo:v0.172.4

# The official image runs as the unprivileged "hugo" user. Root is needed for apk,
# and to write public/ and resources/ into a bind-mounted checkout owned by another uid.
USER root

# Install Ruby and AsciiDoctor
RUN apk add --no-cache \
    ruby \
    ruby-dev \
    build-base \
    && gem install asciidoctor asciidoctor-revealjs --no-document \
    && gem install rouge -v 3.30.0 --no-document \
    && apk del build-base ruby-dev

COPY lib/rouge_sql_jinja.rb /usr/local/lib/site_ruby/3.4.0/rouge_sql_jinja.rb
COPY lib/rouge_monokai_contrast.rb /usr/local/lib/site_ruby/3.4.0/rouge_monokai_contrast.rb

WORKDIR /src

ENTRYPOINT ["hugo"]
