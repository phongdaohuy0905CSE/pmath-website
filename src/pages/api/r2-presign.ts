import type { APIRoute } from 'astro';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { formatFileSize, slugifyVietnamese } from '../../lib/vietnamese';

export const prerender = false;

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

function jsonResponse(payload: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function timingSafeCompare(input: string, expected: string): boolean {
  const inputDigest = createHash('sha256').update(input, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(inputDigest, expectedDigest);
}

export const POST: APIRoute = async ({ request }) => {
  const adminSecret =
    import.meta.env.ADMIN_UPLOAD_SECRET || process.env.ADMIN_UPLOAD_SECRET || '';

  if (!adminSecret) {
    return jsonResponse(
      { error: 'Máy chủ chưa cấu hình biến môi trường ADMIN_UPLOAD_SECRET.' },
      500
    );
  }

  let body: {
    filename?: unknown;
    contentType?: unknown;
    fileSize?: unknown;
    secret?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Dữ liệu gửi lên không phải JSON hợp lệ.' }, 400);
  }

  const secret = typeof body.secret === 'string' ? body.secret : '';
  if (!secret || !timingSafeCompare(secret, adminSecret)) {
    return jsonResponse({ error: 'Mã bí mật không đúng. Vui lòng kiểm tra lại.' }, 401);
  }

  const filename = typeof body.filename === 'string' ? body.filename.trim() : '';
  if (!filename) {
    return jsonResponse({ error: 'Thiếu tên tệp PDF.' }, 400);
  }

  if (body.contentType !== 'application/pdf') {
    return jsonResponse(
      { error: 'Chỉ chấp nhận tệp định dạng PDF (application/pdf).' },
      400
    );
  }

  const fileSize = typeof body.fileSize === 'number' ? body.fileSize : Number.NaN;
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_FILE_SIZE_BYTES) {
    return jsonResponse(
      { error: 'Dung lượng tệp phải lớn hơn 0 và không vượt quá 50 MB.' },
      400
    );
  }

  const accountId = import.meta.env.R2_ACCOUNT_ID || process.env.R2_ACCOUNT_ID || '';
  const accessKeyId =
    import.meta.env.R2_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY_ID || '';
  const secretAccessKey =
    import.meta.env.R2_SECRET_ACCESS_KEY || process.env.R2_SECRET_ACCESS_KEY || '';
  const bucketName = import.meta.env.R2_BUCKET_NAME || process.env.R2_BUCKET_NAME || '';
  const publicUrlBase = import.meta.env.R2_PUBLIC_URL || process.env.R2_PUBLIC_URL || '';

  const missingVars = [
    ['R2_ACCOUNT_ID', accountId],
    ['R2_ACCESS_KEY_ID', accessKeyId],
    ['R2_SECRET_ACCESS_KEY', secretAccessKey],
    ['R2_BUCKET_NAME', bucketName],
    ['R2_PUBLIC_URL', publicUrlBase],
  ]
    .filter(([, val]) => !val)
    .map(([key]) => key);

  if (missingVars.length > 0) {
    return jsonResponse(
      {
        error: `Máy chủ chưa cấu hình đầy đủ biến R2: ${missingVars.join(', ')}.`,
      },
      500
    );
  }

  const baseName = filename.replace(/\.pdf$/i, '');
  const safeSlug = slugifyVietnamese(baseName, 'tai-lieu');
  const now = new Date();
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const shortId = randomBytes(3).toString('hex');
  const objectKey = `${year}/${month}/${safeSlug}-${shortId}.pdf`;

  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: objectKey,
    ContentType: 'application/pdf',
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
  const publicUrl = `${publicUrlBase.replace(/\/+$/, '')}/${objectKey}`;
  const formattedSize = formatFileSize(fileSize);

  return jsonResponse(
    {
      uploadUrl,
      publicUrl,
      formattedSize,
      objectKey,
    },
    200
  );
};
