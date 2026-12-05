import type { ReactNode } from 'react';
import { useText } from '../locale';
import type { useGame } from '../useGame';
import { CreateForm, Dialog, EditRoomForm, ExclusionsForm, InviteDialog, JoinForm } from './Dialogs';
import { CharacterForm, ThanksForm, WishlistForm } from './ProfileDialogs';
import { Button } from './ui';

type Game = ReturnType<typeof useGame>;

export default function ModalView({ game }: { game: Game }) {
  const { t, count } = useText();
  const { modal, modalError, room } = game.state;
  const { busy } = game;
  if (!modal) return null;
  let title: string;
  let contents: ReactNode;

  switch (modal.kind) {
    case 'create':
      title = t('Новая игра');
      contents = <CreateForm busy={busy} onCreate={game.create} />;
      break;
    case 'edit-room':
      if (!room) return null;
      title = t('Изменить игру');
      contents = <EditRoomForm room={room} busy={busy} onSave={game.editRoom} />;
      break;
    case 'join':
      title = t('Вступить в игру');
      contents = <JoinForm code={modal.code} busy={busy} onJoin={game.join} />;
      break;
    case 'invite':
      title = t('Пригласить друзей');
      contents = <InviteDialog code={modal.code} url={modal.url} title={modal.title} telegram={game.state.telegram} onNotice={game.announce} />;
      break;
    case 'draw':
      title = t('Запустить жеребьёвку?');
      contents = <>
        <p>{t('После запуска каждый получит один конверт. Состав комнаты и исключения будут зафиксированы.')}</p>
        <form data-form="draw" onSubmit={(event) => { event.preventDefault(); void game.draw(); }}>
          <Button tone="primary" type="submit" disabled={busy}>{t('Запустить жеребьёвку')}</Button>
        </form>
      </>;
      break;
    case 'exclusions':
      if (!room) return null;
      title = t('Исключения');
      contents = <ExclusionsForm room={room} busy={busy} onChange={game.exclusion} />;
      break;
    case 'outcome': {
      if (!room) return null;
      const cancelling = modal.outcome === 'cancelled';
      title = t(cancelling ? 'Отменить игру?' : 'Завершить игру?');
      contents = <>
        <p>{t(cancelling
          ? 'Игра «{title}» будет отменена для всех участников.'
          : 'Игра «{title}» будет закрыта для всех участников.', { title: room.title })}</p>
        {!cancelling && room.progress && <p>{t('Получение подтвердили {done} из {total} участников.', {
          done: count(room.progress.received), total: count(room.progress.total),
        })}</p>}
        <form data-form="outcome" onSubmit={(event) => { event.preventDefault(); void game.finish(modal.outcome); }}>
          <Button tone={cancelling ? 'danger' : 'primary'} type="submit" disabled={busy}>
            {t(cancelling ? 'Отменить игру' : 'Завершить игру')}
          </Button>
        </form>
      </>;
      break;
    }
    case 'character':
      title = t('Настроить персонажа');
      contents = <CharacterForm profile={modal.profile} busy={busy} onSave={game.saveProfile} />;
      break;
    case 'wishlist':
      title = t(modal.personal ? 'Личный вишлист' : 'Вишлист для этой игры');
      contents = <WishlistForm wishlist={modal.wishlist} personal={modal.personal} busy={busy} onSave={game.saveWishlist} />;
      break;
    case 'reveal-pairs':
      if (!room) return null;
      title = t('Раскрыть пары?');
      contents = <>
        <p>{t('Все участники увидят, кто кому дарил подарок. Отменить раскрытие нельзя.')}</p>
        {room.progress && <p>{t('Получение подтвердили {done} из {total} участников.', {
          done: count(room.progress.received), total: count(room.progress.total),
        })}</p>}
        <form className="page-actions" data-form="reveal-pairs" onSubmit={(event) => { event.preventDefault(); void game.revealPairs(); }}>
          <Button tone="outline" disabled={busy} onClick={game.closeModal}>{t('Назад')}</Button>
          <Button tone="primary" type="submit" disabled={busy}>{t('Раскрыть пары')}</Button>
        </form>
      </>;
      break;
    case 'thanks':
      title = t('Благодарность Санте');
      contents = <ThanksForm thanks={modal.thanks} santaName={modal.santaName} busy={busy} onSave={game.saveThanks} />;
      break;
    case 'delete-room':
      if (!room) return null;
      title = t('Удалить игру?');
      contents = <>
        <p>{t('Игра «{title}», её вишлисты, результаты жеребьёвки и переписки будут удалены у всех участников. Восстановить их нельзя.', { title: room.title })}</p>
        <form className="page-actions" data-form="delete-room" onSubmit={(event) => { event.preventDefault(); void game.deleteRoom(); }}>
          <Button tone="outline" disabled={busy} onClick={game.closeModal}>{t('Назад')}</Button>
          <Button tone="danger" type="submit" disabled={busy}>{t('Удалить игру')}</Button>
        </form>
      </>;
      break;
    case 'delete':
      title = t('Удалить аккаунт?');
      contents = <>
        <p>{t('Имя, персонаж, вишлисты и переписки будут удалены. Если жеребьёвка уже прошла, вашему Санте и получателю будет видно, что профиль удалён.')}</p>
        <form data-form="delete" onSubmit={(event) => { event.preventDefault(); void game.deleteProfile(); }}>
          <Button tone="danger" type="submit" disabled={busy}>{t('Удалить аккаунт')}</Button>
        </form>
      </>;
  }

  return <Dialog key={modal.kind} title={title} error={modalError} busy={busy} onClose={game.closeModal}>{contents}</Dialog>;
}
