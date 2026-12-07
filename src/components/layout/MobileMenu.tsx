import { useEffect, useRef, useState } from 'react';

interface MobileMenuProps {
  brandName: string;
}

const NAV_ITEMS = [
  { href: '/#khoa-hoc', label: 'Khóa học' },
  { href: '/tai-lieu', label: 'Kho tài liệu' },
  { href: '/cham-bai', label: 'Chấm bài' },
  { href: '/phan-hoi', label: 'Phản hồi' },
  { href: '/#ve-gia-su', label: 'Về gia sư' },
];

export default function MobileMenu({ brandName }: MobileMenuProps) {
  const [open, setOpen] = useState(false);
  const openBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      closeBtnRef.current?.focus();

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          setOpen(false);
        }
      };

      window.addEventListener('keydown', onKeyDown);
      return () => {
        document.body.style.overflow = previousOverflow;
        window.removeEventListener('keydown', onKeyDown);
      };
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      openBtnRef.current?.focus();
    }
  }, [open]);

  return (
    <div className="md:hidden">
      <button
        ref={openBtnRef}
        type="button"
        onClick={() => setOpen(true)}
        className="btn-icon"
        aria-label="Mở menu điều hướng"
        aria-expanded={open}
        aria-controls="mobile-nav-drawer"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M4 7h16" />
          <path d="M4 12h16" />
          <path d="M4 17h16" />
        </svg>
      </button>

      <div
        className={`fixed inset-0 z-40 bg-scrim transition-opacity duration-[260ms] ease-editorial ${
          open ? 'opacity-100' : 'pointer-events-none invisible opacity-0'
        }`}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      <aside
        id="mobile-nav-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Menu điều hướng"
        aria-hidden={!open}
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-xs flex-col justify-between border-l border-line bg-canvas p-6 transition-[transform,opacity] duration-[260ms] ease-editorial ${
          open
            ? 'translate-x-0 opacity-100'
            : 'pointer-events-none invisible translate-x-full opacity-0'
        }`}
      >
        <div>
          <div className="flex items-center justify-between border-b border-line pb-4">
            <span className="font-serif text-xl font-medium text-ink">{brandName}</span>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={() => setOpen(false)}
              className="btn-icon"
              aria-label="Đóng menu điều hướng"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>

          <nav aria-label="Điều hướng di động" className="mt-6 flex flex-col gap-1">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="flex min-h-[44px] items-center border-b border-line py-3 text-base font-medium text-ink no-underline hover:text-accent"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>

        <div className="pt-6">
          <a
            href="/#lien-he"
            onClick={() => setOpen(false)}
            className="btn btn-primary w-full"
          >
            Đăng ký học thử
          </a>
        </div>
      </aside>
    </div>
  );
}
