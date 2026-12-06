export function filterJraTree(nodes, query) {
    if (!query) return nodes
    const lowerQuery = query.toLowerCase()

    return (nodes || []).reduce((acc, node) => {
        const matches = (node.kode || '').toLowerCase().includes(lowerQuery) ||
            (node.uraian || '').toLowerCase().includes(lowerQuery)
        const filteredChildren = node.children ? filterJraTree(node.children, query) : []

        if (matches || filteredChildren.length > 0) {
            acc.push({ ...node, children: filteredChildren })
        }
        return acc
    }, [])
}

export function flattenTree(nodes, result = []) {
    for (const node of nodes || []) {
        result.push(node)
        flattenTree(node.children, result)
    }
    return result
}
