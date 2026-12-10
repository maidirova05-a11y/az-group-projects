/**
 * Согласие на сбор и обработку персональных данных (страница /consent) — ru, kk, en.
 * На него ссылаются все формы: регистрация и «Оставить заявку» на azgroup.kz, анкеты на сайтах олимпиад
 * Atlantia и Fibonacci (assets/register.js в их репозиториях), анкета ITECX и формы заявок Ascora.
 *
 * Изменили смысл текста — поменяйте PD_CONSENT_VERSION в shared/schemas.ts и дату в updated:
 * в базе у каждой анкеты и заявки сохраняется версия согласия, которое человек принял.
 * Текст — предложение; перед запуском его должен проверить юрист (см. CLAUDE.md, «Открытые вопросы»).
 */
import type { Lang } from '@shared/i18n';
import type { OfferText } from './offer';

const OPERATOR_RU = 'ТОО «AZ GROUP LLC», БИН 241140003039, Республика Казахстан, г. Астана, мкр Самал, 12, БЦ Spaces, e-mail: info@az-group.kz, тел.: +7 (777) 088-88-44';
const OPERATOR_KK = '«AZ GROUP LLC» ЖШС, БСН 241140003039, Қазақстан Республикасы, Астана қ., Самал ш/а, 12, Spaces БО, e-mail: info@az-group.kz, тел.: +7 (777) 088-88-44';
const OPERATOR_EN = 'AZ GROUP LLC, BIN 241140003039, Spaces Business Centre, 12 Samal microdistrict, Astana, Republic of Kazakhstan, e-mail: info@az-group.kz, phone: +7 (777) 088-88-44';
const SITES = 'www.azgroup.kz, atlantia-olympiads.kz, fibonacci-olympiads.kz, itecx.kz, ascora.education';

export const consent: Record<Lang, OfferText> = {
  ru: {
    title: 'Согласие на сбор и обработку персональных данных',
    updated: 'Редакция от 10 декабря 2026 года',
    blocks: [
      { t: 'p', x: `Отмечая в форме регистрации или заявки на сайтах ${SITES} пункт о согласии на обработку персональных данных и отправляя форму, я в соответствии с Законом Республики Казахстан от 21 мая 2013 года № 94-V «О персональных данных и их защите» свободно, своей волей и в своём интересе (а если участник не достиг 18 лет — как его законный представитель: родитель, усыновитель, опекун или попечитель — и в интересах участника) даю согласие на сбор и обработку персональных данных на следующих условиях.` },

      { t: 'h', x: '1. Собственник и оператор базы, содержащей персональные данные' },
      { t: 'p', x: OPERATOR_RU + ' (далее — Оператор). Базы данных находятся на серверах на территории Республики Казахстан.' },

      { t: 'h', x: '2. Чьи данные и какие' },
      { t: 'li', x: 'участник: фамилия, имя (и отчество при наличии), дата рождения (при регистрации на международный этап), класс или возрастная группа, школа (организация образования), город или населённый пункт, выбранные предметы, направление и этап, страна и место проведения международного этапа, код участника, язык участия, ответы на вопросы анкеты, а для командных направлений — название и состав команды, сведения о тренере (руководителе);' },
      { t: 'li', x: 'законный представитель или контактное лицо: фамилия и имя, номер телефона, адрес электронной почты;' },
      { t: 'li', x: 'загруженные файлы: чеки об оплате участия, сертификаты об участии в соревнованиях (на них могут быть фамилии, имена и другие сведения об участниках и тренере);' },
      { t: 'li', x: 'результаты участия: баллы, место, статус призёра, номера выданных дипломов и сертификатов;' },
      { t: 'li', x: 'технические сведения: язык сайта, страница, с которой выполнен переход, метки рекламных ссылок, необратимый хэш IP-адреса (сам IP-адрес не хранится).' },
      { t: 'p', x: 'Оператор не запрашивает ИИН, домашний адрес, данные документов, удостоверяющих личность, и банковских карт.' },

      { t: 'h', x: '3. Цели обработки' },
      { t: 'li', x: 'регистрация на олимпиады, конкурсы, соревнования и другие мероприятия, допуск к участию, проверка оплаты и сертификатов;' },
      { t: 'li', x: 'исполнение договора на условиях публичной оферты, в том числе организация этапов мероприятия;' },
      { t: 'li', x: 'связь с участником и законным представителем: подтверждение регистрации, напоминания, сообщение результатов, вручение дипломов и наград;' },
      { t: 'li', x: 'подведение и публикация итогов, выдача дипломов и сертификатов и проверка их подлинности;' },
      { t: 'li', x: 'ответ на заявку или вопрос, отправленный через форму на сайте, подбор и оформление участия в лагерях и образовательных программах;' },
      { t: 'li', x: 'защита сайтов от спама и злоупотреблений, учёт обращений.' },

      { t: 'h', x: '4. Какие действия с данными разрешаются' },
      { t: 'p', x: 'Сбор, запись, систематизация, накопление, хранение, уточнение (изменение, дополнение), использование, распространение в объёме пункта 5, передача в объёме пункта 6, обезличивание, блокирование, удаление и уничтожение — с использованием средств автоматизации и без них.' },

      { t: 'h', x: '5. Публикация результатов (общедоступные источники)' },
      { t: 'p', x: 'Я согласен(на), что фамилия и имя участника, класс, школа, город, направление, баллы, место и награда могут быть опубликованы в таблицах результатов на сайтах олимпиад и в сервисе проверки подлинности дипломов и сертификатов на www.azgroup.kz. Номер телефона, e-mail, файлы чеков и сертификатов не публикуются.' },

      { t: 'h', x: '6. Передача третьим лицам и трансграничная передача' },
      { t: 'p', x: '6.1. Данные участника, необходимые для проведения мероприятия, могут передаваться его организаторам, партнёрам и жюри только в том объёме, который нужен для участия. Оператор не продаёт персональные данные и не передаёт их для рекламы.' },
      { t: 'p', x: '6.2. При регистрации на международный этап данные участника (фамилия и имя, дата рождения, класс, школа, город, страна, направление, результаты) и контакты законного представителя передаются иностранному организатору этого этапа, в том числе за пределы Республики Казахстан, в соответствии со статьёй 16 Закона «О персональных данных и их защите». На это в форме регистрации на международный этап даётся отдельное согласие.' },
      { t: 'p', x: '6.3. Данные могут быть предоставлены государственным органам в случаях и порядке, установленных законодательством Республики Казахстан.' },
      { t: 'p', x: '6.4. Копии заявок с форм консультации и записи на сайтах atlantia-olympiads.kz, fibonacci-olympiads.kz и ascora.education передаются в сервисы учёта обращений Битрикс24, а с ascora.education — также в Google Таблицы (Google LLC). Серверы этих сервисов могут находиться за пределами Республики Казахстан; отмечая согласие, я согласен(на) на такую трансграничную передачу.' },

      { t: 'h', x: '7. Срок действия согласия' },
      { t: 'p', x: 'Согласие действует до достижения целей обработки, но не дольше 3 лет после завершения мероприятия, на которое оформлена регистрация (для заявок без регистрации — 1 год после ответа на заявку), либо до его отзыва. После этого данные удаляются или обезличиваются, если законодательство не требует хранить их дольше.' },

      { t: 'h', x: '8. Отзыв согласия и права' },
      { t: 'p', x: 'Я могу в любой момент отозвать согласие, направив заявление на info@az-group.kz или по адресу Оператора с указанием имени участника и номера телефона из регистрации, — кроме случаев, когда отзыв противоречит законам Республики Казахстан или при наличии неисполненного обязательства. Отзыв не влияет на законность обработки до его получения; после отзыва участие в мероприятии может стать невозможным.' },
      { t: 'p', x: 'Я также вправе знать, какие данные обрабатываются, получать их, требовать их изменения и дополнения при наличии оснований, блокирования и уничтожения, если они собраны и обрабатываются с нарушением закона, и обжаловать действия Оператора в уполномоченном органе или в суде. Подробнее — в Политике конфиденциальности: https://www.azgroup.kz/privacy.' },

      { t: 'h', x: '9. Если форму заполняет не законный представитель' },
      { t: 'p', x: 'Если регистрацию оформляет педагог, тренер или представитель организации образования, он подтверждает, что получил согласие законных представителей участников (и участников старше 18 лет) на обработку их данных на этих условиях и ознакомил их с этим текстом.' },
    ],
  },

  kk: {
    title: 'Дербес деректерді жинауға және өңдеуге келісім',
    updated: '2026 жылғы 10 желтоқсандағы редакция',
    blocks: [
      { t: 'p', x: `${SITES} сайттарындағы тіркеу немесе өтінім формасында дербес деректерді өңдеуге келісім туралы тармақты белгілеп, форманы жіберу арқылы мен «Дербес деректер және оларды қорғау туралы» Қазақстан Республикасының 2013 жылғы 21 мамырдағы № 94-V Заңына сәйкес еркін, өз еркіммен және өз мүддем үшін (ал қатысушы 18 жасқа толмаған болса — оның заңды өкілі ретінде: ата-анасы, асырап алушысы, қорғаншысы немесе қамқоршысы ретінде — қатысушының мүддесі үшін) дербес деректерді келесі шарттармен жинауға және өңдеуге келісім беремін.` },

      { t: 'h', x: '1. Дербес деректер қамтылған базаның меншік иесі және операторы' },
      { t: 'p', x: OPERATOR_KK + ' (бұдан әрі — Оператор). Деректер базалары Қазақстан Республикасының аумағындағы серверлерде орналасқан.' },

      { t: 'h', x: '2. Кімнің және қандай деректері' },
      { t: 'li', x: 'қатысушы: тегі, аты (бар болса, әкесінің аты), туған күні (халықаралық кезеңге тіркелген кезде), сыныбы немесе жас тобы, мектебі (білім беру ұйымы), қаласы немесе елді мекені, таңдаған пәндері, бағыты мен кезеңі, халықаралық кезең өтетін ел мен орын, қатысушы коды, қатысу тілі, сауалнама сұрақтарына жауаптары, ал командалық бағыттар үшін — команданың атауы мен құрамы, жаттықтырушы (жетекші) туралы мәліметтер;' },
      { t: 'li', x: 'заңды өкіл немесе байланыс тұлғасы: тегі мен аты, телефон нөмірі, электрондық пошта мекенжайы;' },
      { t: 'li', x: 'жүктелген файлдар: қатысу ақысын төлеу түбіртектері, жарыстарға қатысу сертификаттары (оларда қатысушылар мен жаттықтырушының тегі, аты және басқа мәліметтері болуы мүмкін);' },
      { t: 'li', x: 'қатысу нәтижелері: ұпайлар, орын, жүлдегер мәртебесі, берілген дипломдар мен сертификаттардың нөмірлері;' },
      { t: 'li', x: 'техникалық мәліметтер: сайт тілі, өтуі жасалған бет, жарнамалық сілтемелердің белгілері, IP-мекенжайдың қайтымсыз хэші (IP-мекенжайдың өзі сақталмайды).' },
      { t: 'p', x: 'Оператор ЖСН, үй мекенжайын, жеке басты куәландыратын құжаттардың және банк карталарының деректерін сұрамайды.' },

      { t: 'h', x: '3. Өңдеу мақсаттары' },
      { t: 'li', x: 'олимпиадаларға, конкурстарға, жарыстарға және басқа іс-шараларға тіркеу, қатысуға жіберу, төлем мен сертификаттарды тексеру;' },
      { t: 'li', x: 'жария оферта шарттарындағы шартты орындау, оның ішінде іс-шара кезеңдерін ұйымдастыру;' },
      { t: 'li', x: 'қатысушымен және заңды өкілмен байланыс: тіркеуді растау, еске салу, нәтижелерді хабарлау, дипломдар мен марапаттарды тапсыру;' },
      { t: 'li', x: 'қорытындыларды шығару және жариялау, дипломдар мен сертификаттар беру және олардың түпнұсқалығын тексеру;' },
      { t: 'li', x: 'сайттағы форма арқылы жіберілген өтінімге немесе сұраққа жауап беру, лагерьлер мен білім беру бағдарламаларын таңдау және оларға қатысуды ресімдеу;' },
      { t: 'li', x: 'сайттарды спамнан және теріс пайдаланудан қорғау, өтініштерді есепке алу.' },

      { t: 'h', x: '4. Деректермен қандай әрекеттерге рұқсат етіледі' },
      { t: 'p', x: 'Жинау, жазу, жүйелеу, жинақтау, сақтау, нақтылау (өзгерту, толықтыру), пайдалану, 5-тармақ көлемінде тарату, 6-тармақ көлемінде беру, иесіздендіру, бұғаттау, жою және құрту — автоматтандыру құралдарын пайдаланып және оларсыз.' },

      { t: 'h', x: '5. Нәтижелерді жариялау (жалпыға қолжетімді көздер)' },
      { t: 'p', x: 'Қатысушының тегі мен аты, сыныбы, мектебі, қаласы, бағыты, ұпайлары, орны мен марапаты олимпиада сайттарындағы нәтижелер кестелерінде және www.azgroup.kz сайтындағы дипломдар мен сертификаттардың түпнұсқалығын тексеру қызметінде жариялануы мүмкін екеніне келісемін. Телефон нөмірі, e-mail, түбіртектер мен сертификаттардың файлдары жарияланбайды.' },

      { t: 'h', x: '6. Үшінші тұлғаларға беру және трансшекаралық беру' },
      { t: 'p', x: '6.1. Іс-шараны өткізуге қажетті қатысушы деректері оның ұйымдастырушыларына, серіктестеріне және қазылар алқасына тек қатысу үшін қажетті көлемде ғана берілуі мүмкін. Оператор дербес деректерді сатпайды және оларды жарнама үшін бермейді.' },
      { t: 'p', x: '6.2. Халықаралық кезеңге тіркелген кезде қатысушының деректері (тегі мен аты, туған күні, сыныбы, мектебі, қаласы, елі, бағыты, нәтижелері) және заңды өкілдің байланыс деректері осы кезеңнің шетелдік ұйымдастырушысына, оның ішінде Қазақстан Республикасының шегінен тыс жерге «Дербес деректер және оларды қорғау туралы» Заңның 16-бабына сәйкес беріледі. Бұған халықаралық кезеңге тіркеу формасында жеке келісім беріледі.' },
      { t: 'p', x: '6.3. Деректер Қазақстан Республикасының заңнамасында белгіленген жағдайларда және тәртіппен мемлекеттік органдарға ұсынылуы мүмкін.' },
      { t: 'p', x: '6.4. atlantia-olympiads.kz, fibonacci-olympiads.kz және ascora.education сайттарындағы кеңес алу және жазылу формаларынан түскен өтінімдердің көшірмелері өтініштерді есепке алатын Битрикс24 сервисіне, ал ascora.education сайтынан — Google Кестелерге (Google LLC) де беріледі. Бұл сервистердің серверлері Қазақстан Республикасынан тыс жерде орналасуы мүмкін; келісім белгісін қою арқылы мен осындай трансшекаралық беруге келісемін.' },

      { t: 'h', x: '7. Келісімнің қолданылу мерзімі' },
      { t: 'p', x: 'Келісім өңдеу мақсаттарына қол жеткізілгенге дейін, бірақ тіркеу ресімделген іс-шара аяқталғаннан кейін 3 жылдан аспайтын мерзімге (тіркеусіз өтінімдер үшін — өтінімге жауап берілгеннен кейін 1 жыл) не ол кері қайтарылғанға дейін қолданылады. Осыдан кейін, егер заңнама оларды ұзағырақ сақтауды талап етпесе, деректер жойылады немесе иесіздендіріледі.' },

      { t: 'h', x: '8. Келісімді кері қайтару және құқықтар' },
      { t: 'p', x: 'Мен кез келген уақытта info@az-group.kz мекенжайына немесе Оператордың мекенжайына қатысушының аты мен тіркеудегі телефон нөмірін көрсетіп өтініш жіберу арқылы келісімді кері қайтара аламын — кері қайтару Қазақстан Республикасының заңдарына қайшы келетін немесе орындалмаған міндеттеме бар жағдайларды қоспағанда. Кері қайтару ол алынғанға дейінгі өңдеудің заңдылығына әсер етпейді; кері қайтарғаннан кейін іс-шараға қатысу мүмкін болмай қалуы мүмкін.' },
      { t: 'p', x: 'Сондай-ақ қандай деректер өңделетінін білуге, оларды алуға, негіз болған кезде оларды өзгертуді және толықтыруды, заңды бұза отырып жиналған және өңделген жағдайда бұғаттауды және жоюды талап етуге, Оператордың әрекеттеріне уәкілетті органға немесе сотқа шағымдануға құқылымын. Толығырақ — Құпиялылық саясатында: https://www.azgroup.kz/kk/privacy.' },

      { t: 'h', x: '9. Форманы заңды өкіл толтырмаса' },
      { t: 'p', x: 'Егер тіркеуді педагог, жаттықтырушы немесе білім беру ұйымының өкілі ресімдесе, ол қатысушылардың заңды өкілдерінің (және 18 жастан асқан қатысушылардың) деректерін осы шарттармен өңдеуге келісімін алғанын және оларды осы мәтінмен таныстырғанын растайды.' },
    ],
  },

  en: {
    title: 'Consent to the collection and processing of personal data',
    updated: 'Version of 10 December 2026',
    blocks: [
      { t: 'p', x: `By ticking the personal data consent box in a registration or request form on ${SITES} and submitting the form, I, in accordance with Law of the Republic of Kazakhstan No. 94-V of 21 May 2013 “On Personal Data and Their Protection”, freely, of my own will and in my own interest (and, if the participant is under 18, as their legal representative — parent, adoptive parent, guardian or trustee — and in the participant’s interest), consent to the collection and processing of personal data on the following terms.` },

      { t: 'h', x: '1. Owner and operator of the database containing personal data' },
      { t: 'p', x: OPERATOR_EN + ' (the “Operator”). The databases are hosted on servers located in the Republic of Kazakhstan.' },

      { t: 'h', x: '2. Whose data and which data' },
      { t: 'li', x: 'participant: surname, first name (and patronymic, if any), date of birth (when registering for an international stage), grade or age group, school (educational institution), city or locality, chosen subjects, track and stage, country and venue of the international stage, participant code, language of participation, answers to the form questions and, for team tracks, the team name and members and details of the coach (supervisor);' },
      { t: 'li', x: 'legal representative or contact person: surname and first name, phone number, e-mail address;' },
      { t: 'li', x: 'uploaded files: payment receipts and certificates of participation in competitions (these may contain names and other details of participants and the coach);' },
      { t: 'li', x: 'results: scores, place, prize-winner status, numbers of diplomas and certificates issued;' },
      { t: 'li', x: 'technical data: site language, referring page, advertising link tags, an irreversible hash of the IP address (the IP address itself is not stored).' },
      { t: 'p', x: 'The Operator does not request an IIN, home address, identity document details or bank card details.' },

      { t: 'h', x: '3. Purposes of processing' },
      { t: 'li', x: 'registration for olympiads, contests, competitions and other events, admission to participation, verification of payment and certificates;' },
      { t: 'li', x: 'performance of the contract under the public offer, including organising the stages of the event;' },
      { t: 'li', x: 'communication with the participant and the legal representative: confirmation, reminders, announcement of results, presentation of diplomas and awards;' },
      { t: 'li', x: 'compiling and publishing results, issuing diplomas and certificates and verifying their authenticity;' },
      { t: 'li', x: 'replying to a request or question sent through a form on the website, choosing and arranging participation in camps and educational programmes;' },
      { t: 'li', x: 'protecting the websites against spam and abuse, keeping records of requests.' },

      { t: 'h', x: '4. Permitted actions' },
      { t: 'p', x: 'Collection, recording, systematisation, accumulation, storage, clarification (alteration, supplementing), use, dissemination to the extent of section 5, transfer to the extent of section 6, depersonalisation, blocking, deletion and destruction — with or without automated means.' },

      { t: 'h', x: '5. Publication of results (publicly available sources)' },
      { t: 'p', x: 'I agree that the participant’s surname and first name, grade, school, city, track, score, place and award may be published in the results tables on the olympiad websites and in the diploma and certificate verification service on www.azgroup.kz. Phone numbers, e-mail addresses and receipt or certificate files are not published.' },

      { t: 'h', x: '6. Transfer to third parties and cross-border transfer' },
      { t: 'p', x: '6.1. Participant data needed to run an event may be shared with its organisers, partners and jury only to the extent required for participation. The Operator does not sell personal data or share it for advertising.' },
      { t: 'p', x: '6.2. When registering for an international stage, the participant’s data (surname and first name, date of birth, grade, school, city, country, track, results) and the legal representative’s contact details are transferred to the foreign organiser of that stage, including outside the Republic of Kazakhstan, in accordance with Article 16 of the Law “On Personal Data and Their Protection”. Separate consent for this is given in the international stage registration form.' },
      { t: 'p', x: '6.3. Data may be provided to state authorities in the cases and manner established by the laws of the Republic of Kazakhstan.' },
      { t: 'p', x: '6.4. Copies of requests from the consultation and enrolment forms on atlantia-olympiads.kz, fibonacci-olympiads.kz and ascora.education are also sent to the Bitrix24 request-tracking service and, from ascora.education, to Google Sheets (Google LLC). The servers of these services may be located outside the Republic of Kazakhstan; by ticking the consent box I agree to this cross-border transfer.' },

      { t: 'h', x: '7. Term of consent' },
      { t: 'p', x: 'This consent is valid until the purposes of processing are achieved, but no longer than 3 years after the end of the event for which the registration was made (for requests without registration, 1 year after the reply), or until it is withdrawn. After that the data are deleted or depersonalised unless the law requires longer storage.' },

      { t: 'h', x: '8. Withdrawal of consent and rights' },
      { t: 'p', x: 'I may withdraw this consent at any time by sending a request to info@az-group.kz or to the Operator’s address, stating the participant’s name and the phone number used for registration, except where withdrawal would contradict the laws of the Republic of Kazakhstan or where an obligation remains unfulfilled. Withdrawal does not affect the lawfulness of processing before it was received; after withdrawal, participation in the event may become impossible.' },
      { t: 'p', x: 'I also have the right to know which data are processed, to receive them, to request their alteration and supplementing where there are grounds, to request blocking and destruction if they were collected or processed unlawfully, and to appeal the Operator’s actions to the authorised body or to a court. See also the Privacy Policy: https://www.azgroup.kz/en/privacy.' },

      { t: 'h', x: '9. If the form is filled in by someone other than the legal representative' },
      { t: 'p', x: 'If the registration is made by a teacher, coach or representative of an educational institution, they confirm that they have obtained the consent of the participants’ legal representatives (and of participants aged 18 or over) to the processing of their data on these terms and have made them aware of this text.' },
    ],
  },
};
