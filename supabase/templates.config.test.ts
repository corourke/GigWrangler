import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '..');
const config = readFileSync(resolve(root, 'supabase/config.toml'), 'utf8');

// Supabase's template keys and the subjects agreed for them.
const TEMPLATES: Record<string, string> = {
  invite: "You're invited to GigWrangler",
  recovery: 'Reset your GigWrangler password',
  magic_link: 'Your GigWrangler sign-in link',
  email_change: 'Confirm your new GigWrangler email address',
  confirmation: 'Confirm your GigWrangler account',
};

describe('account email templates', () => {
  for (const [key, subject] of Object.entries(TEMPLATES)) {
    describe(key, () => {
      const file = `supabase/templates/${key}.html`;

      it('is wired in config.toml with its subject and a file that exists', () => {
        const section = config.split(/^\[auth\.email\.template\./m).find((s) => s.startsWith(`${key}]`));
        expect(section, `[auth.email.template.${key}] is missing`).toBeDefined();
        const body = section!.split(/^\[/m)[0];
        expect(body).toContain(`subject = "${subject}"`);
        expect(body).toContain(`content_path = "./${file}"`);
        expect(existsSync(resolve(root, file))).toBe(true);
      });

      it('has a link to follow, branded, and nothing that could leak or break', () => {
        const html = readFileSync(resolve(root, file), 'utf8');
        expect(html).toContain('{{ .ConfirmationURL }}');
        expect(html).toContain('GigWrangler');
        // Only Supabase's placeholders: no real address, URL or remote image.
        expect(html).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
        expect(html.replace(/\{\{[^}]*\}\}/g, '')).not.toMatch(/https?:\/\//i);
        expect(html).not.toMatch(/<img/i);
        expect(html).not.toMatch(/<script/i);
      });
    });
  }

  it('leaves SMTP and sender settings out of the repo', () => {
    expect(config).not.toMatch(/^\[auth\.email\.smtp\]/m);
    expect(config).not.toMatch(/^\s*(pass|admin_email)\s*=/m);
  });

  // #506: an invited person is asked to choose a password, and the email says so.
  it('the invitation says the link leads to choosing a password', () => {
    const html = readFileSync(resolve(root, 'supabase/templates/invite.html'), 'utf8');
    expect(html).toMatch(/Accept the invitation and choose a password/);
    expect(html).toMatch(/choose a password/i);
  });
});
