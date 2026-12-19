import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle, Store } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { clearNewSocialAccount, PROVIDER_NAMES, readNewSocialAccount, type NewSocialAccount } from '@/lib/socialAuth';
import { whatsAppLinkProps } from '@/lib/whatsapp';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { tx } from '@/i18n/locale';

/** Pages where the notice waits: the sign-in pages finish the sign-in first, onboarding comes before everything. */
const WAIT_ON = /^\/(giris|kayit|sifremi-unuttum|sifre-yenile|hosgeldin)(\/|$)/;

/**
 * Shown once after a Google / Apple sign-in created a new customer account (noteNewSocialAccount): says that
 * this is a new customer account and how a business owner gets back to the business account. Dismissing it in
 * any way ends it; "Çıkış yap" signs out and opens the sign-in page.
 */
export function NewSocialAccountNotice() {
  const { profile, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<NewSocialAccount | null>(null);
  const [leaving, setLeaving] = useState(false);

  // Read again on every page change: the flag is written just before the sign-in navigates away.
  useEffect(() => {
    if (!profile || profile.role !== 'customer' || WAIT_ON.test(location.pathname)) {
      setNotice(null);
      return;
    }
    setNotice(readNewSocialAccount(profile.id));
  }, [profile, location.pathname]);

  if (!notice) return null;

  const provider = PROVIDER_NAMES[notice.provider];

  const stay = () => {
    clearNewSocialAccount();
    setNotice(null);
  };

  const leave = async () => {
    setLeaving(true);
    clearNewSocialAccount();
    try {
      await signOut();
    } finally {
      setLeaving(false);
      setNotice(null);
      navigate('/giris', { replace: true });
    }
  };

  return (
    <Modal
      open
      onClose={stay}
      title={tx('Yeni müşteri hesabınız açıldı', 'Your new customer account is ready')}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" loading={leaving} onClick={() => void leave()}>
            {tx('Çıkış yap, işletme hesabıyla gir', 'Sign out and use my business account')}
          </Button>
          <Button onClick={stay} disabled={leaving}>
            {tx('Müşteri olarak devam et', 'Continue as a customer')}
          </Button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed text-mist">
        {tx(
          `${provider} ile ilk kez giriş yaptığınız için sizin için yeni bir müşteri hesabı açıldı. Bu hesapla randevu alabilirsiniz.`,
          `You signed in with ${provider} for the first time, so a new customer account was created for you. You can book appointments with it.`,
        )}
      </p>
      <div className="mt-4 rounded-2xl border border-warning-500/30 bg-warning-500/10 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-white">
          <Store className="h-4 w-4 shrink-0 text-warning-300" aria-hidden="true" />
          {tx('İşletme sahibi misiniz?', 'Do you own a business?')}
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-mist">
          {tx(
            'İşletme paneliniz ve randevu talepleriniz bu hesapta görünmez. Çıkış yapın, sonra işletmenizi açarken kullandığınız telefon numarası veya e-posta ve şifrenizle giriş yapın.',
            'Your business panel and booking requests are not in this account. Sign out, then sign in with the phone number or email and the password you used for your business.',
          )}
        </p>
        <a
          {...whatsAppLinkProps(tx('Merhaba, Rango işletme hesabıma giriş yapamıyorum.', 'Hello, I cannot sign in to my Rango business account.'))}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-gold-400 hover:text-gold-300"
        >
          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
          {tx('Şifrenizi bilmiyor musunuz? WhatsApp’tan yazın', 'Don’t know your password? Message us on WhatsApp')}
        </a>
      </div>
    </Modal>
  );
}
