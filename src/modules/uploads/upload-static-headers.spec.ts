import { uploadStaticHeaders } from './upload-static-headers.js';

describe('uploadStaticHeaders (QA-0048)', () => {
  it.each(['report.pdf', 'rows.csv', 'feed.json', 'notes.txt', 'no-extension'])(
    'forces attachment and nosniff for %s',
    (name) => {
      expect(uploadStaticHeaders(`/uploads/files/${name}`)).toEqual({
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'attachment',
      });
    },
  );

  it.each(['photo.webp', 'photo.jpg', 'photo.jpeg', 'photo.png', 'photo.gif'])(
    'keeps %s inline but still sends nosniff',
    (name) => {
      const headers = uploadStaticHeaders(`C:\\uploads\\images\\${name}`);
      expect(headers['X-Content-Type-Options']).toBe('nosniff');
      expect(headers['Content-Disposition']).toBeUndefined();
    },
  );
});
