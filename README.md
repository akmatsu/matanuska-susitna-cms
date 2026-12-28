# CMS (Content Management System)

> [!WARNING] 
> **This Repo will be archived soon.**
> 
> we are in the process of swapping to a new [Laravel Based CMS](https://github.com/akmatsu/web-cms). Once our work on that project is complete, this repo will be marked as Archived. Please note the new repo is set to private for now, but we plan to make it public once we finish cutting everything over.

A modern headless CMS built with [Keystone.js](https://keystonejs.com/), featuring GraphQL API, TypeSense search integration, and Azure AD authentication.

> [!IMPORTANT]
> **The database schema is frozen.** This repo is being sunset. The new CMS system now controls the database schema, so schema changes must be made there, not here.
>
> Do not add, remove, or rename models or stored fields. Do not change field settings that affect the database, such as the type, required/nullable, indexes, defaults, or relationships. Do not edit `apps/cms/schema.prisma` or create, edit, or delete migrations.
>
> You can still make changes that leave the schema alone, like bug fixes in hooks, access control, or the admin UI. Running `pnpm run cms:migrate` to apply the existing migrations is also fine.
>
> To check your change, run `pnpm run cms:dev` (it rebuilds `schema.prisma` from the models), then run `git diff apps/cms/schema.prisma`. It should show no changes.

## Features

- 🚀 Headless CMS powered by Keystone.js
- 📱 GraphQL API for flexible content delivery
- 🔍 Full-text search powered by TypeSense
- 🔐 Entra AD authentication integration
- 📦 S3 storage integration for media files
- 🔄 Advanced content workflow with draft/publish system
- 👥 Role-based access control
- 📬 GovDelivery integration for notifications

## Dev Prerequisites

- [Node.js 20+](https://nodejs.org/en/download/)
- [PostgreSQL database](https://www.postgresql.org/download/) - Follow instructions for your OS. If you're a borough employee using WSL, follow [Ubuntu instructions for PostgreSQL APT Repository](https://www.postgresql.org/download/linux/ubuntu/).
- [TypeSense server](https://typesense.org/docs/guide/install-typesense.html#option-2-local-machine-self-hosting) - self-hosted, look for your OS instructions If you're a borough employee using WSL, follow [DEB package instructions](https://typesense.org/docs/guide/install-typesense.html#deb-package-on-ubuntu-debian).
- [Redis Server](https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/apt/)
- [pnpm package manager](https://pnpm.io/installation#using-npm)
- Entra AD account (for authentication) - contact Web Team for help.

## Setting up Dev Environment

1. Make sure you've installed all the [prerequisites](#dev-prerequisites).
1. Create a PostgreSQL database for the CMS:

   ```bash
   sudo -u postgres psql
   # In psql shell, run:
   CREATE DATABASE msb_cms;
   CREATE USER msb_cms_user WITH PASSWORD 'your_password';
   ALTER DATABASE msb_cms OWNER TO msb_cms_user;
   ```

1. Clone the repository
1. Install dependencies:

   ```bash
   pnpm install --ignore-scripts
   ```

1. Set up environment variables:
   copy `apps/cms/.env.example` to `apps/cms/.env` and fill in the required values.

   ```bash
   cp apps/cms/.env.example apps/cms/.env
   ```

   Please note that for local development your typesense API key can be found in your typesense server ini file. Usually located at `/etc/typesense/typesense-server.ini` on Linux systems.

   to find it run `cat /etc/typesense/typesense-server.ini | grep api-key`

1. Run database migrations

   ```bash
   pnpm run cms:migrate
   ```

1. Run dev so keystone can run it's inital setup:

   ```bash
   pnpm run cms:dev
   ```

1. Run database migrations:

   ```bash
   pnpm run cms:migrate
   ```

1. Seed Data (optional):

   ```bash
   pnpm run cms:seed --filter=cms
   ```

1. Start the development server:
   ```bash
   pnpm run cms:dev
   ```

The CMS will be available at [`http://localhost:3333`](http://localhost:3333).

## Project Structure

```
apps/
  cms/              # Main CMS application
    keystone.ts     # Keystone configuration
    admin/          # Admin UI customizations
    migrations/     # Database migrations
    src/           # Source code
      app/         # Core application code
      components/  # React components
      utils/      # Utility functions
```

## Deployment

The project includes GitHub Actions workflows for automated deployment. The deployment process:

1. Builds the application
2. Packages required files
3. Deploys to the specified server
4. Sets up environment variables
5. Runs database migrations

## Available Scripts

Review root [package.json](./package.json).

## Contributing

1. Create a new branch for your feature
2. Make your changes. Do not change the database schema (see the [schema freeze note](#cms-content-management-system) at the top).
3. [Submit a pull request in GitHub](https://github.com/akmatsu/matanuska-susitna-cms/pulls)

## License

Copyright (c) 2025 [The Matanuska-Susitna Borough](https://matsugov.us) Licensed under the [MIT License](/LICENSE.MD).
