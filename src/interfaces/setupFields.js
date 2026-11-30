// Copyright (c) 2026 Power Development
const field = (key, ar, en, type = 'text', extra = {}) => ({ key, ar, en, type, ...extra });
const bool = (key, ar, en) => field(key, ar, en, 'boolean');
const number = (key, ar, en, min, max) => field(key, ar, en, 'number', { min, max });
const roles = (key, ar, en) => field(key, ar, en, 'roles');
const channel = (key, ar, en, category = false) => field(key, ar, en, 'channel', { category });
const choice = (key, ar, en, options) => field(key, ar, en, 'choice', { options });
export const sections = [
  'categories',
  'design',
  'panels',
  'interaction',
  'staff',
  'logs',
  'autoClose',
  'rating',
  'stats',
  'protection',
  'language'
];
export const setupFields = {
  interaction: [
    choice('interactionMode', 'طريقة فتح التكتات', 'Interaction mode', ['buttons', 'select'])
  ],
  design: [
    choice('visualMode', 'نوع التصميم', 'Visual mode', ['embed', 'v2']),
    field('appearance.title', 'العنوان', 'Title', 'text', { max: 256 }),
    field('appearance.description', 'الوصف', 'Description', 'paragraph', { max: 2500 }),
    field('appearance.color', 'لون HEX', 'HEX color', 'color'),
    field('appearance.image', 'الصورة', 'Image', 'url'),
    field('appearance.thumbnail', 'الشعار', 'Thumbnail', 'url'),
    field('appearance.footer', 'الفوتر', 'Footer', 'text', { max: 256 }),
    bool('appearance.timestamp', 'التوقيت', 'Timestamp')
  ],
  staff: [
    roles('staff.roleIds', 'رولات الدعم', 'Support roles'),
    roles('staff.adminRoleIds', 'رولات الإدارة', 'Administrator roles'),
    bool('staff.hideAfterClaim', 'إخفاء التكت بعد الاستلام', 'Hide after claim')
  ],
  logs: [
    channel('logs.channelId', 'قناة السجلات', 'Audit channel'),
    field('logs.events', 'أنواع السجلات', 'Audit events', 'multi', {
      options: [
        'open',
        'close',
        'claim',
        'unclaim',
        'members',
        'remove',
        'owner',
        'transfer',
        'rename',
      'settings',
        'delete',
        'reopen',
        'lock',
        'unlock'
      ]
    }),
    ...[
      'open',
      'close',
      'claim',
      'unclaim',
      'members',
      'remove',
      'owner',
      'transfer',
      'rename',
      'settings',
      'delete',
      'reopen',
      'lock',
      'unlock'
    ].map((key) => channel(`logs.eventChannels.${key}`, `قناة ${key}`, `${key} channel`))
  ],
  autoClose: [
    bool('autoClose.enabled', 'حالة الحذف التلقائي', 'Automatic deletion enabled'),
    number('autoClose.idleHours', 'مدة الحذف بعد آخر رسالة بالساعات', 'Delete after idle hours', 0.1, 8760)
  ],
  rating: [
    bool('rating.enabled', 'تقييم الدعم', 'Support rating'),
    channel('rating.channelId', 'روم تقييمات الإداريين', 'Staff ratings channel')
  ],
  protection: [
    number('protection.cooldownSeconds', 'الانتظار بالثواني', 'Cooldown seconds', 0, 86400),
    number('protection.maxOpen', 'حد التكتات لكل عضو', 'Open tickets per member', 1, 20),
    roles('protection.requiredRoleIds', 'الرولات المطلوبة', 'Required roles'),
    roles('protection.blockedRoleIds', 'الرولات الممنوعة', 'Blocked roles')
  ],
  language: [choice('language', 'اللغة', 'Language', ['ar', 'en'])],

};
export const categoryFields = [
  field('name', 'الاسم', 'Name', 'text', { max: 80 }),
  field('description', 'الوصف', 'Description', 'text', { max: 100 }),
  field('emoji', 'الإيموجي', 'Emoji', 'text', { max: 80 }),
  field('ticketName', 'قالب اسم التكت', 'Ticket name', 'text', { max: 80 }),
  roles('roleIds', 'رولات الدعم', 'Support roles'),
  channel('parentId', 'كاتيجوري Discord', 'Discord category', true),
  bool('enabled', 'حالة القسم', 'Enabled'),
  number('order', 'الترتيب', 'Order', 0, 10000),
  number('maxOpen', 'حد التكتات لكل عضو', 'Tickets per member', 1, 10),
  field('welcome', 'رسالة الترحيب', 'Welcome message', 'paragraph', { max: 1500 }),
  field('color', 'لون HEX', 'HEX color', 'color'),
  field('buttonLabel', 'نص الزر', 'Button label', 'text', { max: 80 }),
  choice('buttonStyle', 'لون الزر', 'Button style', ['primary', 'secondary', 'success', 'danger']),
  choice('notification', 'الإشعارات', 'Notifications', ['none', 'owner', 'staff', 'both'])
];
export const panelFields = [
  field('name', 'اسم اللوحة', 'Panel name', 'text', { max: 80 }),
  channel('channelId', 'قناة اللوحة', 'Panel channel'),
  field('categoryIds', 'الأقسام الظاهرة؛ فارغ للكل', 'Categories; empty for all', 'categories'),
  choice('interactionMode', 'طريقة التفاعل', 'Interaction mode', ['inherit', 'buttons', 'select']),
  choice('visualMode', 'نوع التصميم', 'Visual mode', ['inherit', 'embed', 'v2'])
];
export const getPath = (object, path) =>
  path.split('.').reduce((current, key) => current?.[key], object);
export function setPath(object, path, value) {
  const keys = path.split('.');
  let current = object;
  for (const key of keys.slice(0, -1)) {
    current[key] ??= {};
    current = current[key];
  }
  current[keys.at(-1)] = value;
}
export const fieldLabel = (field, language) => (language === 'en' ? field.en : field.ar);
