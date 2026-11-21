import type { Check, L10n, Severity } from '../shared/types';

function backendCheck(id: string, name: L10n, provider: 'supabase' | 'firebase', severity: Severity, title: L10n, why: L10n, fix: L10n): Check {
  return { id, name, section: 'security', stacks: ['*'], severity, probe: { kind: 'backend', provider }, title, why, fix: { generic: fix } };
}

export const backendChecks: Check[] = [
  backendCheck('supabase-table-readable', { es: 'Tablas de Supabase', en: 'Supabase tables' }, 'supabase', 'high',
    { es: 'Tabla de Supabase legible sin iniciar sesión', en: 'Supabase table readable without login' },
    {
      es: 'Se puede leer sin iniciar sesión. Revisá si es intencional: un catálogo público está bien, datos de usuarios no. Con la clave pública de tu frontend cualquiera lee estas filas. Muestro una estimación de cuántas hay, no su contenido.',
      en: 'It can be read without logging in. Check whether that is intended: a public catalogue is fine, user data is not. With the public key in your frontend anyone can read these rows. I show an estimate of how many there are, not what they hold.',
    },
    {
      es: 'Activá Row Level Security en la tabla (alter table ... enable row level security) y creá políticas que dejen leer solo lo que corresponde a cada usuario.',
      en: 'Turn on Row Level Security for the table (alter table ... enable row level security) and add policies that let each user read only what belongs to them.',
    }),
  backendCheck('supabase-bucket-list', { es: 'Buckets de Supabase Storage', en: 'Supabase Storage buckets' }, 'supabase', 'medium',
    { es: 'Se pueden listar los buckets de Supabase Storage', en: 'Supabase Storage buckets can be listed' },
    {
      es: 'Cualquiera con la clave pública ve qué buckets tenés. Es el primer paso para buscar archivos que no deberían estar a la vista.',
      en: 'Anyone with the public key can see which buckets you have. It is the first step toward finding files that should not be visible.',
    },
    {
      es: 'Revisá las políticas de storage.buckets y storage.objects: sacá las que dan select a anon y dejá solo lo que tu app necesita.',
      en: 'Review the policies on storage.buckets and storage.objects: remove the ones that grant select to anon and keep only what your app needs.',
    }),
  backendCheck('supabase-signup-open', { es: 'Registro en Supabase', en: 'Supabase signup' }, 'supabase', 'info',
    { es: 'Cualquiera puede crear una cuenta en tu Supabase', en: 'Anyone can sign up to your Supabase project' },
    {
      es: 'El registro está abierto. Está bien si tu app lo necesita, pero entonces las políticas para usuarios logueados tienen que ser igual de estrictas.',
      en: 'Signup is open. That is fine if your app needs it, but then the policies for logged-in users must be just as strict.',
    },
    {
      es: 'Si no necesitás registro público, desactivalo en Authentication, Sign In / Providers. Si lo necesitás, revisá que "authenticated" no lea más de la cuenta.',
      en: 'If you do not need public signup, turn it off under Authentication, Sign In / Providers. If you do, check that "authenticated" cannot read more than it should.',
    }),
  backendCheck('firebase-rtdb-open', { es: 'Realtime Database de Firebase', en: 'Firebase Realtime Database' }, 'firebase', 'critical',
    { es: 'La Realtime Database de Firebase se puede leer sin iniciar sesión', en: 'The Firebase Realtime Database can be read without logging in' },
    {
      es: 'Las reglas dejan leer la base desde la raíz. Cualquiera puede descargar todo lo que hay guardado ahí.',
      en: 'The rules allow reading the database from the root. Anyone can download everything stored in it.',
    },
    {
      es: 'Cambiá las reglas de la base para que ".read" no sea true en la raíz y pedí auth en cada ruta, por ejemplo: ".read": "auth != null".',
      en: 'Change the database rules so ".read" is not true at the root and require auth on each path, for example: ".read": "auth != null".',
    }),
  backendCheck('firebase-firestore-readable', { es: 'Colecciones de Firestore', en: 'Firestore collections' }, 'firebase', 'high',
    { es: 'Colección de Firestore legible sin iniciar sesión', en: 'Firestore collection readable without login' },
    {
      es: 'Se puede leer sin iniciar sesión. Revisá si es intencional: un catálogo público está bien, datos de usuarios no. Las reglas dejan listar esta colección a cualquiera. Comprobé que hay al menos un documento, sin leer su contenido.',
      en: 'It can be read without logging in. Check whether that is intended: a public catalogue is fine, user data is not. The rules let anyone list this collection. I checked there is at least one document, without reading its content.',
    },
    {
      es: 'Ajustá las reglas de Firestore para esa colección: nada de "allow read: if true". Pedí request.auth y limitá cada usuario a sus propios documentos.',
      en: 'Tighten the Firestore rules for that collection: no "allow read: if true". Require request.auth and limit each user to their own documents.',
    }),
  backendCheck('firebase-storage-list', { es: 'Archivos de Firebase Storage', en: 'Firebase Storage files' }, 'firebase', 'high',
    { es: 'Se pueden listar los archivos de Firebase Storage', en: 'Firebase Storage files can be listed' },
    {
      es: 'Cualquiera puede pedir la lista de archivos del bucket y después bajarlos uno por uno.',
      en: 'Anyone can request the list of files in the bucket and then download them one by one.',
    },
    {
      es: 'Cambiá las reglas de Storage para que "allow read" o "allow list" pidan request.auth y limitá cada usuario a su carpeta.',
      en: 'Change the Storage rules so "allow read" or "allow list" require request.auth and limit each user to their own folder.',
    }),
];
