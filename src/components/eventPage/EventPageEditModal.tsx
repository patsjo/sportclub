import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { AutoComplete, Button, Form, Input, message, Space } from 'antd';
import { ClassicEditor } from 'ckeditor5';
import { observer } from 'mobx-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import {
  defaultVideoName,
  descriptionHtml,
  eventorResultUrl,
  IEventLink,
  IEventPage,
  isValidSection
} from '../../utils/eventPageHelper';
import {
  fetchEventorEvent,
  fetchSplitTimesLinks,
  liveloxLinks,
  seriesLinks,
  withoutExisting
} from '../../utils/eventLinksHelper';
import { fileAsBase64, getFileType } from '../../utils/fileHelper';
import { errorRequiredField, IFile } from '../../utils/formHelper';
import { PostJsonData } from '../../utils/api';
import { getPageId } from '../../utils/htmlEditorMenuHelper';
import { useMobxStore } from '../../utils/mobxStore';
import { INewsFileRequest } from '../../utils/requestInterfaces';
import { IHtmlPageResponse } from '../../utils/responseInterfaces';
import { safeHref } from '../../utils/simpleHtml';
import { youtubeEmbedUrl } from '../../utils/youtube';
import FormItem from '../formItems/FormItem';
import UploadDragger from '../formItems/UploadDragger';
import CustomCKEditor from '../htmlEditor/CustomCKEditor';
import { ScrollBodyModal } from '../styled/ScrollBodyModal';
import { IEventorEvent } from '../../utils/responseEventorInterfaces';
import SectionSelect from './SectionSelect';
import { useEventMapApi } from './useEventMapApi';

/** The same as in php/include/eventmap.php */
const maxFileSize = 10000000;
const fileTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'];

const LinkRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto;
  gap: 8px;
  margin-bottom: 6px;
`;
const CaptionRow = styled.label`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: 8px;
  align-items: center;
  margin-bottom: 6px;
  > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;
const Heading = styled.div`
  font-size: 11px;
  margin: 10px 0 4px 0;
`;

interface IEventPageForm {
  menuPath?: string;
  place?: string;
  links?: Partial<IEventLink>[];
  /** Saved among the links, a link to a video in YouTube is embedded in the page */
  videos?: Partial<IEventLink>[];
  files?: IFile[];
}

interface IEventPageEditModalProps {
  event: IEventPage;
  onClose: () => void;
  onSaved: (event: IEventPage) => void;
}

/** The section, place, text, links and images of an event. The name and date come from Eventor or the event map. */
const EventPageEditModal = observer(({ event, onClose, onSaved }: IEventPageEditModalProps) => {
  const { t } = useTranslation();
  const { clubModel, globalStateModel, sessionModel } = useMobxStore();
  const { query, save } = useEventMapApi();
  const [form] = Form.useForm<IEventPageForm>();
  const [saving, setSaving] = useState(false);
  const [findingLinks, setFindingLinks] = useState<string>();
  const [editor, setEditor] = useState<ClassicEditor>();
  const [initialDescription] = useState(() => descriptionHtml(event.description));
  const [files, setFiles] = useState<{ uid: string; name: string }[]>(
    event.files.map(file => ({ uid: file.fileId.toString(), name: file.fileName ?? '' }))
  );
  const [captions, setCaptions] = useState<Record<string, string>>(
    Object.fromEntries(event.files.map(file => [file.fileId.toString(), file.caption]))
  );

  const onOk = async () => {
    if (!editor) return;
    let values: IEventPageForm;
    try {
      values = await form.validateFields();
    } catch {
      // The form shows what is wrong
      return;
    }
    setSaving(true);
    try {
      const iFiles: (INewsFileRequest & { caption: string })[] = [];
      for (const file of values.files ?? []) {
        const caption = captions[file.uid]?.trim() ?? '';
        iFiles.push(
          file.isOriginalFile
            ? { iFileID: parseInt(file.uid), caption }
            : {
                iFileID: -1,
                iFileData: await fileAsBase64(file.originFileObj),
                iMimeType: getFileType(file),
                iFileSize: file.size,
                iFileName: file.name,
                caption
              }
        );
      }
      const saved = await save<IEventPage>({
        iType: 'PAGE',
        eventId: event.eventId,
        source: event.source,
        menuPath: values.menuPath?.trim() ?? '',
        place: values.place ?? '',
        description: editor.getData(),
        links: [
          ...(values.links ?? []),
          ...(values.videos ?? []).map(({ name, url }) => ({ name: name?.trim() || defaultVideoName, url }))
        ],
        iFiles
      });
      message.success(t('eventPage.Saved'));
      if (saved) onSaved(saved);
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  /** Adds the links that are found to those in the form, or tells why there are none */
  const addLinks = async (type: string, notFound: string, find: () => Promise<IEventLink[]>) => {
    setFindingLinks(type);
    try {
      const found = await find();
      // Read after the search, the links may have been changed meanwhile
      const links: Partial<IEventLink>[] = form.getFieldValue('links') ?? [];
      const newLinks = withoutExisting(found, links);
      if (newLinks.length > 0) form.setFieldValue('links', [...links, ...newLinks]);
      else message.info(found.length > 0 ? t('eventPage.LinkAlreadyAdded') : notFound);
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setFindingLinks(undefined);
    }
  };

  const eventorProxy = clubModel.eventorCorsProxy;
  const eventorEventsUrl = event.source === 'eventor' ? clubModel.eventor?.eventsUrl : undefined;
  const findEventorLinks = async (find: (proxy: string, eventorEvent: IEventorEvent) => Promise<IEventLink[]>) => {
    if (!eventorProxy || !eventorEventsUrl) return [];
    const eventorEvent = await fetchEventorEvent(eventorProxy, eventorEventsUrl, event.eventId);
    return eventorEvent ? find(eventorProxy, eventorEvent) : [];
  };

  const findSeries = async () => {
    const menuPath = (form.getFieldValue('menuPath') as string | undefined)?.trim();
    if (!menuPath || !isValidSection(menuPath)) return [];
    const htmlEditorUrl = clubModel.module('HTMLEditor')?.queryUrl;
    const pageId = globalStateModel.htmlEditorMenu ? getPageId(globalStateModel.htmlEditorMenu, menuPath) : undefined;
    const [events, page] = await Promise.all([
      query<IEventPage[]>({ iType: 'SECTION', menuPath }),
      htmlEditorUrl && pageId
        ? PostJsonData<IHtmlPageResponse>(
            htmlEditorUrl,
            { iType: 'PAGE', iPageID: pageId },
            true,
            sessionModel.authorizationHeader
          )
        : undefined
    ]);
    return seriesLinks(menuPath, events ?? [], page?.data ?? '', t('eventPage.Standings'));
  };

  const eventorUrl = event.source === 'eventor' ? clubModel.eventor?.url : undefined;

  return (
    <ScrollBodyModal
      open
      closable={false}
      maskClosable={false}
      // The dialogs of the editor (a link, ...) are outside the modal, they would lose the focus to it
      focusable={{ trap: false }}
      title={`${t('eventPage.EditTitle')}: ${event.name}`}
      width={800}
      style={{ top: 40 }}
      okText={t('common.Save')}
      cancelText={t('common.Cancel')}
      okButtonProps={{ loading: saving, disabled: !editor }}
      cancelButtonProps={{ disabled: saving }}
      onOk={onOk}
      onCancel={onClose}
    >
      <Form<IEventPageForm>
        form={form}
        layout="vertical"
        initialValues={{
          menuPath: event.menuPath ?? '',
          place: event.place ?? '',
          links: event.links.filter(link => !youtubeEmbedUrl(link.url)),
          videos: event.links
            .filter(link => youtubeEmbedUrl(link.url))
            .map(({ name, url }) => ({ name: name === defaultVideoName ? '' : name, url })),
          files: event.files.map(file => ({
            uid: file.fileId.toString(),
            name: file.fileName,
            type: file.fileType,
            size: file.fileSize,
            status: 'done',
            isOriginalFile: true,
            url: clubModel.attachmentUrl + file.fileId,
            thumbUrl: file.imageWidth && file.imageHeight ? clubModel.attachmentUrl + file.fileId : undefined
          }))
        }}
      >
        <FormItem
          name="menuPath"
          label={t('eventPage.Section')}
          extra={t('eventPage.SectionInfo')}
          rules={[
            {
              validator: (_, value?: string) =>
                !value?.trim() || isValidSection(value.trim())
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('eventPage.SectionFormat')))
            },
            { max: 255 }
          ]}
        >
          <SectionSelect />
        </FormItem>
        <FormItem name="place" label={t('eventPage.Place')} rules={[{ max: 255 }]}>
          <Input />
        </FormItem>
        <FormItem label={t('eventPage.Text')}>
          <CustomCKEditor isReadOnly={false} data={initialDescription} onReady={setEditor} />
        </FormItem>

        <Heading>{t('eventPage.Links')}</Heading>
        <Form.List name="links">
          {(fields, { add, remove }) => (
            <>
              {fields.map(field => (
                <LinkRow key={field.key}>
                  <FormItem
                    name={[field.name, 'name']}
                    rules={[{ required: true, message: errorRequiredField(t, 'eventPage.LinkName') }, { max: 100 }]}
                  >
                    <AutoComplete
                      options={[
                        t('eventPage.Results'),
                        t('eventPage.SplitTimes'),
                        'Livelox',
                        t('eventPage.Standings')
                      ].map(value => ({ value }))}
                      placeholder={t('eventPage.LinkName')}
                      aria-label={t('eventPage.LinkName')}
                    />
                  </FormItem>
                  <FormItem
                    name={[field.name, 'url']}
                    rules={[
                      {
                        validator: (_, value?: string) =>
                          /^(https?:\/\/|\/)/i.test(value?.trim() ?? '') && safeHref(value)
                            ? Promise.resolve()
                            : Promise.reject(new Error(t('eventPage.LinkFormat')))
                      },
                      { max: 1000 }
                    ]}
                  >
                    <Input placeholder={t('eventPage.LinkUrl')} aria-label={t('eventPage.LinkUrl')} />
                  </FormItem>
                  <Button
                    icon={<DeleteOutlined />}
                    aria-label={t('common.Delete')}
                    onClick={() => remove(field.name)}
                  />
                </LinkRow>
              ))}
              <Space wrap>
                <Button size="small" icon={<PlusOutlined />} onClick={() => add({ name: '', url: '' })}>
                  {t('eventPage.AddLink')}
                </Button>
                {eventorUrl ? (
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    disabled={!!findingLinks}
                    onClick={() =>
                      addLinks('results', '', () =>
                        Promise.resolve([
                          { name: t('eventPage.Results'), url: eventorResultUrl(eventorUrl, event.eventId) }
                        ])
                      )
                    }
                  >
                    {t('eventPage.Results')}
                  </Button>
                ) : null}
                {eventorProxy && eventorEventsUrl ? (
                  <>
                    <Button
                      size="small"
                      icon={<PlusOutlined />}
                      loading={findingLinks === 'splitTimes'}
                      disabled={!!findingLinks}
                      onClick={() =>
                        addLinks('splitTimes', t('eventPage.NoSplitTimes'), () =>
                          findEventorLinks((proxy, eventorEvent) =>
                            fetchSplitTimesLinks(proxy, eventorEvent, t('eventPage.SplitTimes'))
                          )
                        )
                      }
                    >
                      {t('eventPage.SplitTimes')}
                    </Button>
                    <Button
                      size="small"
                      icon={<PlusOutlined />}
                      loading={findingLinks === 'livelox'}
                      disabled={!!findingLinks}
                      onClick={() =>
                        addLinks('livelox', t('eventPage.NoLivelox'), () =>
                          findEventorLinks(async (_, eventorEvent) => liveloxLinks(eventorEvent))
                        )
                      }
                    >
                      Livelox
                    </Button>
                  </>
                ) : null}
                <Button
                  size="small"
                  icon={<PlusOutlined />}
                  loading={findingLinks === 'series'}
                  disabled={!!findingLinks}
                  onClick={() => addLinks('series', t('eventPage.NoSeries'), findSeries)}
                >
                  {t('eventPage.Series')}
                </Button>
              </Space>
            </>
          )}
        </Form.List>

        <div style={{ margin: '16px 0 8px 0' }}>
          <UploadDragger
            form={form}
            fieldName="files"
            maxByteSize={maxFileSize}
            multiple={true}
            allowedFileTypes={fileTypes}
            label={t('eventPage.Images')}
            extra={t('eventPage.ImagesInfo')}
            onChange={async fileList => setFiles(fileList.map(({ uid, name }) => ({ uid, name })))}
          />
        </div>
        {files.length > 0 ? <Heading>{t('eventPage.Caption')}</Heading> : null}
        {files.map(file => (
          <CaptionRow key={file.uid}>
            <span title={file.name}>{file.name}</span>
            <Input
              value={captions[file.uid] ?? ''}
              maxLength={255}
              onChange={e => setCaptions(old => ({ ...old, [file.uid]: e.target.value }))}
            />
          </CaptionRow>
        ))}

        <Heading>{t('eventPage.Videos')}</Heading>
        <Form.List name="videos">
          {(fields, { add, remove }) => (
            <>
              {fields.map(field => (
                <LinkRow key={field.key}>
                  <FormItem name={[field.name, 'name']} rules={[{ max: 100 }]}>
                    <Input placeholder={t('eventPage.VideoCaption')} aria-label={t('eventPage.VideoCaption')} />
                  </FormItem>
                  <FormItem
                    name={[field.name, 'url']}
                    rules={[
                      {
                        validator: (_, value?: string) =>
                          youtubeEmbedUrl(value)
                            ? Promise.resolve()
                            : Promise.reject(new Error(t('eventPage.VideoFormat')))
                      },
                      { max: 1000 }
                    ]}
                  >
                    <Input placeholder="https://youtu.be/…" aria-label={t('eventPage.LinkUrl')} />
                  </FormItem>
                  <Button
                    icon={<DeleteOutlined />}
                    aria-label={t('common.Delete')}
                    onClick={() => remove(field.name)}
                  />
                </LinkRow>
              ))}
              <Button size="small" icon={<PlusOutlined />} onClick={() => add({ name: '', url: '' })}>
                {t('eventPage.AddVideo')}
              </Button>
            </>
          )}
        </Form.List>
      </Form>
    </ScrollBodyModal>
  );
});

export default EventPageEditModal;
