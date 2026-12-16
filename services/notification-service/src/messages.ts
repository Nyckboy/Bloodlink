import type { NotificationType, Params } from './model';

/**
 * Server-side texts for emails and pushes, in French and Arabic (the two app languages).
 * The web app has its own translations of the same types for the in-app list.
 */
type Template = (p: Params) => { title: string; body: string };

const urgencyFr: Record<string, string> = { CRITICAL: 'Critique', HIGH: 'Élevée', NORMAL: 'Normale' };
const urgencyAr: Record<string, string> = { CRITICAL: 'حرجة', HIGH: 'مرتفعة', NORMAL: 'عادية' };
const types = (p: Params) =>
  Array.isArray(p.bloodTypes) ? p.bloodTypes.join(', ') : String(p.bloodType ?? '');

const fr: Record<NotificationType, Template> = {
  REQUEST_ALERT: (p) => ({
    title: `Besoin ${urgencyFr[String(p.urgency)] ?? ''} : ${types(p)} à ${p.centerName}`,
    body: `À ${p.distanceKm} km de chez vous. Ouvrez BloodLink pour répondre et obtenir l'itinéraire.`
  }),
  REQUEST_CLOSED: (p) => ({
    title: p.reason === 'FULFILLED' ? 'Besoin couvert, merci !' : 'Demande annulée',
    body: `La demande de ${p.centerName ?? 'ce centre'} est close : inutile de vous déplacer.`
  }),
  DONOR_RESPONSE: (p) => ({
    title:
      p.status === 'ACCEPTED' ? `Un donneur ${p.bloodType} arrive` : `Un donneur ${p.bloodType} a décliné`,
    body:
      p.status === 'ACCEPTED'
        ? `À ${p.distanceKm} km du centre.`
        : 'La demande reste ouverte aux autres donneurs.'
  }),
  DONATION_CONFIRMED: () => ({
    title: 'Don confirmé, merci !',
    body: 'Votre don est enregistré. Il peut aider jusqu’à 3 patients.'
  }),
  STOCK_LOW: (p) => ({
    title: `Stock ${p.bloodType} bas : ${p.units}/${p.minThreshold} poches`,
    body: 'Une demande préremplie vous attend sur le tableau de bord.'
  }),
  ELIGIBLE_AGAIN: () => ({
    title: 'Vous pouvez donner à nouveau',
    body: 'Votre délai de récupération est terminé. Répondez à une alerte près de chez vous.'
  }),
  SHORTAGE_FORECAST: (p) => ({
    title: `${p.bloodType} bientôt en rupture à ${p.centerName}`,
    body: `Rupture prévue vers le ${p.emptyOn}. Vous êtes éligible : passez donner cette semaine.`
  }),
  STOCK_FORECAST: (p) => ({
    title: `Prévision : ${p.bloodType} épuisé vers le ${p.emptyOn}`,
    body: `Environ ${p.dailyNeed} poche(s)/jour, ${p.units} en stock. ${p.invited} donneur(s) éligible(s) invité(s).`
  }),
  COMMUNITY_ALERT: (p) => ({
    title: `${types(p)} recherché pour un patient (${urgencyFr[String(p.urgency)] ?? ''})`,
    body: `Don au ${p.centerName}, ${p.centerCity}, pour un patient de ${p.hospitalName}. À ${p.distanceKm} km de chez vous.`
  }),
  COMMUNITY_RESPONSE: (p) => ({
    title: `${p.donorFirstName ?? 'Un donneur'} (${p.bloodType}) vient donner`,
    body: 'Retrouvez son numéro dans « Mes demandes ».'
  }),
  COMMUNITY_DONATED: (p) => ({
    title: 'Un don a été confirmé par le centre',
    body: `Don ${p.bloodType} confirmé pour votre patient. Merci au donneur !`
  }),
  COMMUNITY_VERIFIED: (p) => ({
    title: 'Votre demande est vérifiée par le centre',
    body: `${p.centerName} a confirmé le besoin : les donneurs voient le badge « Vérifiée ».`
  })
};

const ar: Record<NotificationType, Template> = {
  REQUEST_ALERT: (p) => ({
    title: `حاجة ${urgencyAr[String(p.urgency)] ?? ''}: ${types(p)} في ${p.centerName}`,
    body: `على بعد ${p.distanceKm} كلم منك. افتح BloodLink للرد والحصول على الطريق.`
  }),
  REQUEST_CLOSED: (p) => ({
    title: p.reason === 'FULFILLED' ? 'تمت تغطية الحاجة، شكرًا!' : 'تم إلغاء الطلب',
    body: 'تم إغلاق الطلب: لا داعي للتنقل.'
  }),
  DONOR_RESPONSE: (p) => ({
    title: p.status === 'ACCEPTED' ? `متبرع ${p.bloodType} في الطريق` : `متبرع ${p.bloodType} اعتذر`,
    body:
      p.status === 'ACCEPTED' ? `على بعد ${p.distanceKm} كلم من المركز.` : 'يبقى الطلب مفتوحًا لمتبرعين آخرين.'
  }),
  DONATION_CONFIRMED: () => ({
    title: 'تم تأكيد تبرعك، شكرًا!',
    body: 'تم تسجيل تبرعك. يمكن أن يساعد حتى 3 مرضى.'
  }),
  STOCK_LOW: (p) => ({
    title: `مخزون ${p.bloodType} منخفض: ${p.units}/${p.minThreshold} أكياس`,
    body: 'طلب معبأ مسبقًا في انتظارك على لوحة القيادة.'
  }),
  ELIGIBLE_AGAIN: () => ({
    title: 'يمكنك التبرع من جديد',
    body: 'انتهت فترة التعافي. استجب لتنبيه قريب منك.'
  }),
  SHORTAGE_FORECAST: (p) => ({
    title: `نقص قريب في ${p.bloodType} في ${p.centerName}`,
    body: `النفاد متوقع حوالي ${p.emptyOn}. أنت مؤهل: تبرع هذا الأسبوع.`
  }),
  STOCK_FORECAST: (p) => ({
    title: `توقع: نفاد ${p.bloodType} حوالي ${p.emptyOn}`,
    body: `حوالي ${p.dailyNeed} كيس/يوم، ${p.units} في المخزون. تمت دعوة ${p.invited} متبرع(ين) مؤهل(ين).`
  }),
  COMMUNITY_ALERT: (p) => ({
    title: `مطلوب ${types(p)} لمريض (${urgencyAr[String(p.urgency)] ?? ''})`,
    body: `التبرع في ${p.centerName}، ${p.centerCity}، لمريض في ${p.hospitalName}. على بعد ${p.distanceKm} كلم منك.`
  }),
  COMMUNITY_RESPONSE: (p) => ({
    title: `${p.donorFirstName ?? 'متبرع'} (${p.bloodType}) قادم للتبرع`,
    body: 'تجد رقمه في « طلباتي ».'
  }),
  COMMUNITY_DONATED: (p) => ({
    title: 'أكد المركز تبرعًا',
    body: `تم تأكيد تبرع ${p.bloodType} لمريضك. شكرًا للمتبرع!`
  }),
  COMMUNITY_VERIFIED: (p) => ({
    title: 'تم التحقق من طلبك من طرف المركز',
    body: `أكد ${p.centerName} الحاجة: يرى المتبرعون شارة « موثق ».`
  })
};

export function render(type: NotificationType, params: Params) {
  return { fr: fr[type](params), ar: ar[type](params) };
}

/** Plain-text email with both languages. */
export function emailOf(
  type: NotificationType,
  params: Params,
  firstName: string,
  appUrl: string,
  link: string | null
) {
  const { fr: f, ar: a } = render(type, params);
  const url = `${appUrl}${link ?? '/'}`;
  return {
    subject: `BloodLink · ${f.title}`,
    text: [
      `Bonjour ${firstName},`,
      '',
      f.body,
      url,
      '',
      '———',
      '',
      `مرحبًا ${firstName}،`,
      a.title,
      a.body,
      '',
      'Le don de sang est volontaire et gratuit (loi 03-94). التبرع بالدم تطوعي ومجاني.'
    ].join('\n')
  };
}
