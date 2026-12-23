"""Independent reader for the saved design assertions in UI tests."""
import json


def read_design(text):
    layer = json.loads(text)
    assert 'openaecSchema' not in layer['header'] and '/v2026.52.1/' in layer['imports'][0]['uri']
    links = {n['path']: n.get('inherits', {}) for n in layer['data']}
    nodes = {n['path']: n['attributes'] for n in layer['data']}
    assert len(nodes) == len(layer['data'])
    project, = [a['openaec::stair::project'] for a in nodes.values() if 'openaec::stair::project' in a]
    settings = project['settings']
    settings['stair'] = None
    settings['stairwell']['instances'] = []
    for path in project['instances']:
        placed = nodes[path]['openaec::stair::instance']
        definition = nodes[links[path]['definition']]['openaec::stair::definition']
        item = dict(placed['placement'], type=definition['family'])
        if placed['role'] == 'primary':
            settings['stair'] = dict(item, **definition['parameters'])
        else:
            settings['stairwell']['instances'].append(dict(item, params=definition['parameters']))
    assert bool(settings['stair']) == settings['stairEnabled']
    return settings


def confirm_ifcx(page):
    dialog = page.get_by_role('dialog', name='IFCX-bestandsdetails')
    dialog.get_by_role('button', name='Project openen').click()
    dialog.wait_for(state='hidden')
