// Общая валидация сценариев для сервера и админки.
// Встроенные дела идут с четырьмя раундами; свои игры редактируются отдельно.
export const storyClueRounds: readonly number[] = [1, 2, 3, 4];
export const minStoryChapters = storyClueRounds.length - 1;

type RecordValue = Record<string, unknown>;

function isRecord(value: unknown): value is RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function textFields(value: RecordValue, fields: string[]) {
  return fields.every(field => value[field] === undefined || typeof value[field] === 'string');
}

export function validateScenario(
  value: unknown,
  expectedId: string,
  original?: { suspects: readonly { id: string }[]; eliminationOrder?: readonly string[] }
): string | null {
  if (!isRecord(value)) return 'Сценарий должен быть объектом JSON.';
  if (value.id !== expectedId) return 'Идентификатор дела менять нельзя.';
  if (!hasText(value.title)) return 'Укажите название дела.';
  if (!hasText(value.solution)) return 'Напишите объяснение разгадки.';
  if (!textFields(value, ['description', 'crime', 'victim', 'location', 'icon', 'bg', 'rulesAudioUrl', 'solutionAudioUrl'])) {
    return 'Описание дела, значок и ссылки должны быть текстом.';
  }

  if (!Array.isArray(value.chapters) || value.chapters.length < minStoryChapters) {
    return 'Добавьте главы для первых трёх раундов. Четвёртая глава необязательна.';
  }
  if (value.chapters.length > storyClueRounds.length) return 'В деле может быть не больше четырёх глав.';
  for (const [index, chapter] of value.chapters.entries()) {
    const label = `Глава ${index + 1}`;
    if (!isRecord(chapter) || !hasText(chapter.title) || !hasText(chapter.text)) {
      return `${label}: заполните название и текст.`;
    }
    if (chapter.round !== index + 1) return `${label}: номер главы должен совпадать с её позицией в списке.`;
    if (!textFields(chapter, ['atmosphere', 'bg', 'audioUrl'])) return `${label}: проверьте описание атмосферы и ссылки.`;
  }

  if (!Array.isArray(value.suspects) || value.suspects.length < 2) {
    return 'В деле должны быть хотя бы два подозреваемых.';
  }
  const suspectIds = new Set<string>();
  const guiltyIds: string[] = [];
  for (const [index, suspect] of value.suspects.entries()) {
    const label = `Подозреваемый №${index + 1}`;
    if (!isRecord(suspect) || !hasText(suspect.name)) return `${label}: укажите имя.`;
    if (!hasText(suspect.id) || suspectIds.has(suspect.id)) {
      return `${label}: проверьте, что у персонажа есть свой уникальный идентификатор.`;
    }
    if (!textFields(suspect, ['role', 'icon', 'description', 'motive', 'alibi', 'secret', 'verdict', 'verdictAudioUrl']) ||
        (suspect.isGuilty !== undefined && typeof suspect.isGuilty !== 'boolean')) {
      return `${label}: проверьте поля карточки персонажа.`;
    }
    suspectIds.add(suspect.id);
    if (suspect.isGuilty) guiltyIds.push(suspect.id);
  }
  if (original && (suspectIds.size !== original.suspects.length || !original.suspects.every(suspect => suspectIds.has(suspect.id)))) {
    return 'Состав подозреваемых менять нельзя. Можно редактировать карточки существующих персонажей.';
  }
  if (!hasText(value.killerId) || !suspectIds.has(value.killerId) ||
      guiltyIds.length !== 1 || guiltyIds[0] !== value.killerId) {
    return 'В разделе «Развязка» выберите одного виновника из списка подозреваемых.';
  }

  const eliminationOrder = value.eliminationOrder === undefined ? original?.eliminationOrder : value.eliminationOrder;
  if (eliminationOrder !== undefined) {
    if (!Array.isArray(eliminationOrder)) return 'Проверьте порядок снятия подозрений.';
    const seen = new Set<string>();
    for (const id of eliminationOrder) {
      if (typeof id !== 'string' || !suspectIds.has(id) || id === value.killerId || seen.has(id)) {
        return 'В порядке снятия подозрений есть повтор, неизвестный персонаж или виновник.';
      }
      seen.add(id);
    }
  }

  if (!Array.isArray(value.clues) || value.clues.length === 0) return 'Добавьте хотя бы одну улику.';
  for (const [index, clue] of value.clues.entries()) {
    const label = `Улика №${index + 1}`;
    if (!isRecord(clue) || !hasText(clue.name) || !hasText(clue.desc)) {
      return `${label}: заполните название и описание.`;
    }
    if (typeof clue.round !== 'number' || !storyClueRounds.includes(clue.round)) {
      return `${label}: выберите раунд с 1 по 4.`;
    }
    if (!textFields(clue, ['type', 'icon', 'audioUrl'])) return `${label}: проверьте вид, значок и ссылку на аудио.`;
  }

  return null;
}
