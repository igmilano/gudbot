import type { Check } from '../shared/types';

export const dnsChecks: Check[] = [
  {
    id: 'spf',
    name: { es: 'SPF (correo)', en: 'SPF (email)' },
    section: 'security',
    stacks: ['*'],
    skipOn: ['platform-subdomain'],
    severity: 'medium',
    probe: { kind: 'dns', record: 'SPF' },
    title: {
      es: 'El dominio no tiene registro SPF',
      en: 'The domain has no SPF record',
    },
    why: {
      es: 'Sin SPF, cualquiera puede mandar mails que dicen venir de tu dominio y es más fácil que pasen como tuyos.',
      en: 'Without SPF, anyone can send email claiming to come from your domain and it is easier for it to pass as yours.',
    },
    fix: {
      generic: {
        es: 'Agregá un registro TXT en el dominio con los servidores que mandan tu mail, por ejemplo: v=spf1 include:_spf.google.com -all. Si el dominio no manda mail, usá v=spf1 -all.',
        en: 'Add a TXT record on the domain listing the servers that send your email, for example: v=spf1 include:_spf.google.com -all. If the domain sends no email, use v=spf1 -all.',
      },
    },
  },
  {
    id: 'dmarc',
    name: { es: 'DMARC (correo)', en: 'DMARC (email)' },
    section: 'security',
    stacks: ['*'],
    skipOn: ['platform-subdomain'],
    severity: 'medium',
    probe: { kind: 'dns', record: 'DMARC' },
    title: {
      es: 'El dominio no tiene registro DMARC',
      en: 'The domain has no DMARC record',
    },
    why: {
      es: 'DMARC les dice a los proveedores de mail qué hacer con los mails falsos que usan tu dominio. Sin él, los suelen dejar pasar y no te enterás.',
      en: 'DMARC tells email providers what to do with forged email that uses your domain. Without it they usually let it through and you never find out.',
    },
    fix: {
      generic: {
        es: 'Agregá un registro TXT en _dmarc.tudominio con: v=DMARC1; p=quarantine; rua=mailto:dmarc@tudominio. Empezá con p=none si querés ver los reportes antes de bloquear.',
        en: 'Add a TXT record at _dmarc.yourdomain with: v=DMARC1; p=quarantine; rua=mailto:dmarc@yourdomain. Start with p=none if you want to read the reports before blocking.',
      },
    },
  },
  {
    id: 'caa',
    name: { es: 'CAA (certificados)', en: 'CAA (certificates)' },
    section: 'security',
    stacks: ['*'],
    skipOn: ['platform-subdomain'],
    severity: 'info',
    probe: { kind: 'dns', record: 'CAA' },
    title: {
      es: 'El dominio no tiene registro CAA',
      en: 'The domain has no CAA record',
    },
    why: {
      es: 'CAA dice qué autoridades pueden emitir certificados para tu dominio. Sin él, cualquiera de ellas puede hacerlo.',
      en: 'CAA states which certificate authorities may issue certificates for your domain. Without it, any of them can.',
    },
    fix: {
      generic: {
        es: 'Agregá un registro CAA con la autoridad que usás, por ejemplo: 0 issue "letsencrypt.org".',
        en: 'Add a CAA record naming the authority you use, for example: 0 issue "letsencrypt.org".',
      },
    },
  },
];
