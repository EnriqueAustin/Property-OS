import { BadRequestException } from '@nestjs/common';
import { EmailTemplatesService } from './email-templates.service';
import { sanitizeTemplateHtml, stripHtml } from './templates/html-escape.util';

describe('EmailTemplatesService', () => {
  let repo: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock; find: jest.Mock };
  let service: EmailTemplatesService;
  const fallback = { subject: 'built-in', html: '<p>built-in</p>' };

  beforeEach(() => {
    repo = {
      findOne: jest.fn(),
      create: jest.fn((d) => d),
      save: jest.fn((d) => Promise.resolve(d)),
      find: jest.fn(),
    };
    service = new EmailTemplatesService(repo as any);
  });

  describe('renderTemplate', () => {
    it('returns the built-in fallback when the property has no custom template', async () => {
      repo.findOne.mockResolvedValue(null);
      const out = await service.renderTemplate('p1', 'booking_confirmation', { guestName: 'A' }, fallback);
      expect(out).toBe(fallback);
    });

    it('substitutes variables into the custom template and escapes HTML in the body', async () => {
      repo.findOne.mockResolvedValue({ subject: 'Hi {{guestName}}', body_html: '<p>Hello {{guestName}}</p>' });
      const out = await service.renderTemplate(
        'p1',
        'booking_confirmation',
        { guestName: '<img src=x onerror=alert(1)>' },
        fallback,
      );
      expect(out.subject).toBe('Hi <img src=x onerror=alert(1)>');
      expect(out.html).not.toContain('<img');
      expect(out.html).toContain('&lt;img');
    });

    it('does not re-escape variables flagged as trusted HTML', async () => {
      repo.findOne.mockResolvedValue({ subject: 's', body_html: '<div>{{changes}}</div>' });
      const out = await service.renderTemplate(
        'p1',
        'booking_modified',
        { changes: '<p>a</p>' },
        fallback,
        ['changes'],
      );
      expect(out.html).toBe('<div><p>a</p></div>');
    });

    it('treats replacement patterns in values literally', async () => {
      repo.findOne.mockResolvedValue({ subject: '{{guestName}}', body_html: '{{guestName}}' });
      const out = await service.renderTemplate('p1', 'booking_confirmation', { guestName: "$& $1" }, fallback);
      expect(out.subject).toBe('$& $1');
    });
  });

  describe('upsert', () => {
    it('rejects unknown template types', async () => {
      await expect(service.upsert('p1', 'not_a_type', 's', 'b')).rejects.toThrow(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('sanitises stored HTML', async () => {
      repo.findOne.mockResolvedValue(null);
      await service.upsert(
        'p1',
        'booking_confirmation',
        's',
        '<p onclick="x()">hi</p><script>alert(1)</script><a href="javascript:alert(1)">l</a>',
      );
      const saved = repo.save.mock.calls[0][0];
      expect(saved.body_html).not.toContain('<script');
      expect(saved.body_html).not.toContain('onclick');
      expect(saved.body_html).not.toContain('javascript:');
    });
  });

  describe('sanitisers', () => {
    it('stripHtml removes tags from review comments', () => {
      expect(stripHtml('<script>alert(1)</script>Great <b>stay</b>')).toBe('Great stay');
    });

    it('sanitizeTemplateHtml keeps benign markup', () => {
      expect(sanitizeTemplateHtml('<p style="color:red">x</p>')).toBe('<p style="color:red">x</p>');
    });
  });
});
